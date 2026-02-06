import OpenAI from "openai";
import path from "node:path";
import fs from "node:fs/promises";
import crypto from "node:crypto";
import dotenv from "dotenv";
dotenv.config();

function sanitizeFilenamePart(str, maxLen = 80) {
  const s = String(str || "")
    .replace(/[\r\n\t]/g, " ")
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
    .replace(/\s+/g, " ")
    .trim();
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function shortHash(input) {
  return crypto.createHash("sha256").update(input).digest("hex").slice(0, 12);
}

async function safeMkdir(dir) {
  await fs.mkdir(dir, { recursive: true });
}

async function safeReadFile(filePath, maxLen = 8000) {
  try {
    const code = await fs.readFile(filePath, "utf8");
    return code.slice(0, maxLen);
  } catch {
    return "";
  }
}

export default function openaiBuildErrorsPlugin(options = {}) {
  const {
    model = "gpt-4.1-mini",
    outputDir = ".openai-error-reports",
    maxCodeLength = 8000,
    includeStack = true,
    sendToBrowserConsole = true,
  } = options;

  const apiKey = process.env.OPENAI_API_KEY;
  const openai = apiKey ? new OpenAI({ apiKey }) : null;

  let viteServer = null;
  let projectRoot = process.cwd();
  let alreadyHandled = false;

  function terminalPrint(text) {
    console.log("\n================ ChatGPT (OpenAI) ================\n");
    console.log(text);
    console.log("\n==================================================\n");
  }

  function pushToBrowserConsole(text, meta = {}) {
    if (!sendToBrowserConsole || !viteServer) return;
    viteServer.ws.send({
      type: "custom",
      event: "openai:error-analysis",
      data: { text, meta },
    });
  }

  function makeReportFilename(error, fileId) {
    const errMsg = sanitizeFilenamePart(error?.message || "unknown_error");
    const filePart = sanitizeFilenamePart(fileId || "unknown_file");
    const h = shortHash(
      `${error?.message || ""}::${fileId || ""}::${error?.stack || ""}`,
    );
    return `${filePart}__${errMsg}__${h}.md`;
  }

  async function askOpenAI({ error, id, code }) {
    if (!openai) {
      return {
        ok: false,
        text:
          "OpenAI non appelé : OPENAI_API_KEY manquant.\n" +
          "Rapport généré avec l’erreur brute uniquement.",
      };
    }

    const prompt = [
      "Tu es un assistant de debug pour Vite/Rollup.",
      "Analyse l’erreur de build ci-dessous. Donne : cause probable, emplacement, correctif concret, et si possible un patch.",
      "",
      `### Fichier (id)`,
      id || "unknown",
      "",
      `### Message d'erreur`,
      error?.message || String(error),
      "",
      includeStack ? `### Stack\n${error?.stack || "(no stack)"}\n` : "",
      `### Code concerné`,
      "```js",
      (code || "").trim(),
      "```",
    ].join("\n");

    try {
      const res = await openai.responses.create({
        model,
        input: prompt,
      });

      return {
        ok: true,
        text: res.output_text || "(Réponse vide)",
      };
    } catch (e) {
      const msg =
        e?.status === 429
          ? `OpenAI error 429 (quota): ${e.message}`
          : `OpenAI error: ${e?.message || String(e)}`;

      return {
        ok: false,
        text:
          `${msg}\n\n` +
          "Rapport généré avec l’erreur brute. " +
          "Quand ton quota redevient OK, tu auras l’analyse automatique.",
      };
    }
  }

  async function writeReport({ error, id, code, answerText, answerOk }) {
    const outAbs = path.resolve(projectRoot, outputDir);
    await safeMkdir(outAbs);

    const filename = makeReportFilename(error, id);
    const fullPath = path.join(outAbs, filename);

    const content = [
      `# Rapport erreur Vite — Analyse OpenAI`,
      ``,
      `## Fichier`,
      id || "unknown",
      ``,
      `## Message`,
      error?.message || String(error),
      ``,
      includeStack
        ? `## Stack\n\`\`\`\n${error?.stack || "(no stack)"}\n\`\`\`\n`
        : "",
      `## Code (extrait)`,
      code
        ? ["```js", code.trim(), "```"].join("\n")
        : "_Impossible de lire le fichier ou code vide._",
      ``,
      `## Réponse OpenAI`,
      answerOk ? "_(succès)_\n" : "_(échec / fallback)_\n",
      answerText,
      ``,
      `---`,
      `Généré le: ${new Date().toISOString()}`,
    ].join("\n");

    await fs.writeFile(fullPath, content, "utf8");
    return fullPath;
  }

  async function handleError(error, idHint = null) {
    // évite double exécution
    if (alreadyHandled) return;
    alreadyHandled = true;

    const id = error?.id || idHint || "unknown";
    const code =
      id && id !== "unknown" ? await safeReadFile(id, maxCodeLength) : "";

    const answer = await askOpenAI({ error, id, code });

    terminalPrint(answer.text);

    const reportPath = await writeReport({
      error,
      id,
      code,
      answerText: answer.text,
      answerOk: answer.ok,
    });

    console.log(`📝 Rapport sauvegardé: ${reportPath}`);

    pushToBrowserConsole(answer.text, {
      file: id,
      reportPath,
      openaiOk: answer.ok,
    });
  }

  return {
    name: "vite-plugin-openai-build-errors",
    enforce: "post",

    configResolved(config) {
      projectRoot = config.root || process.cwd();
    },

    configureServer(server) {
      viteServer = server;
    },

    transformIndexHtml(html) {
      if (!sendToBrowserConsole) return html;

      const script = `
<script type="module">
  if (import.meta.hot) {
    import.meta.hot.on("openai:error-analysis", (payload) => {
      const { text, meta } = payload || {};
      console.groupCollapsed("%c[OpenAI] Analyse d'erreur Vite", "font-weight:bold");
      if (meta) console.log("Meta:", meta);
      console.log(text);
      console.groupEnd();
    });
  }
</script>
      `.trim();

      return html.includes("</head>")
        ? html.replace("</head>", `${script}\n</head>`)
        : `${script}\n${html}`;
    },

    async buildEnd(error) {
      if (!error) return;

      try {
        await handleError(error);
      } catch (e) {
        console.error(
          "[vite-plugin-openai-build-errors] Erreur interne:",
          e?.message || e,
        );
      }
    },
  };
}
