# Orbia

**A personal and small-team AI knowledge workbench backed by Git.**

Orbia treats Git as the single source of truth for your knowledge, projects, and AI agents. People and AI agents read, think, and deliver on top of the same living Markdown context — with Daily Journals, isolated project Spaces, a priority-driven Desk, wide-screen Discussions, file-first Agents, data tables, whiteboards, and a full MCP server.

> *Orbia is independently developed and built on [Folio](https://github.com/evergreen-it-dev/folio) (MIT). See [Built on Folio](#built-on-folio) and [License](#license).*

```bash
git clone https://github.com/absir1949/orbia.git
cd orbia
docker compose up -d
```

Open <http://localhost:4870>, create your first account, and start writing.

---

## Core Philosophy

Orbia is designed around three practical constraints of working with AI agents:

1. **Human attention is single-threaded.** Multi-agent output creates noise fast. Orbia is built to fight entropy — compressing parallel AI activity into clear, reviewable states instead of noisy chat feeds.
2. **Documents are shared authoritative memory.** Chat logs are high-noise; distilled Markdown documents (`Docs`) and reusable workflows (`Skills`) are high-signal context shared by both people and every connected AI agent.
3. **Thinking and execution are separate.** Exploring an idea requires synchronous, wide-screen, multi-perspective debate (`Discussions`). Executing a clear task should happen asynchronously with reviewable deliverables (`Desk` & `Sessions`), with Git-backed documents acting as the contract between the two.

---

## Key Capabilities

### Unified Vault & Spaces
- **Vault → Space hierarchy**: All your digital assets live in a unified Git-backed vault (`data/vault/<slug>/`) with clean Markdown files, zero lock-in, and full Git history.
- **Context boundaries per Space**: Keep a default `Home` space for daily life and loose notes, and spin up dedicated Spaces for projects, products, or domains — each with its own pages, rules, and agents.
- **Promote any page to a Space**: Turn a growing document and its subpages into a standalone Space with one action (from the UI or via MCP).

### Daily Journal
- **Zero-friction capture**: Press `Cmd/Ctrl+J` from anywhere to jump straight into today's journal (`journals/YYYY-MM-DD.md`), auto-focused at the end of the page in Live edit mode.
- **Calendar navigation**: Browse past entries in a dedicated calendar panel while keeping daily logs folded out of your main project trees.
- **Agent-accessible**: External agents and the built-in assistant can read and append to journals via `read_journals` and `append_journal`.

### Desk & Wide-Screen Discussions
- **Desk**: Organizes active AI threads and work items by human attention priority (`Needs You`, `To Review`, `Running`, and collapsible `Done`) so you always know what requires a decision.
- **Wide-screen Discussions**: Long-form, bubble-free reading and thinking threads paired side-by-side with live documents — start a Discussion directly from any page, bring in specialist perspectives, and distill outcomes straight back into Markdown.

### File-First Unified Agents
- **Transparent, Git-versioned agents**: Define global and space-specific agents under `.agent/` using plain Markdown files (`identity.md`, `memory.md`, and `skills/`). Edit an agent's instructions or memory like any other document, with full Git history and rollback.
- **Built-in Orbia AI + external connectors**: Use your own API keys (Anthropic Claude, Cursor, MiniMax, or any OpenAI-compatible endpoint such as OpenRouter, Ollama, vLLM, or LM Studio) without markup, or connect external coding and research agents over MCP.

### Rich Knowledge Primitives (All in Git)
- **Documents**: Real-time collaborative Markdown editor with Reading, Live edit, and Source modes, `[[wikilinks]]`, `@mentions`, callouts, collapsible sections, Mermaid visual diagrams, and offline editing.
- **Data tables & Forms**: Typed columns, saved views, filters, sorting, and public or internal forms stored as readable `.table.md` and `.form.md` files.
- **Whiteboards**: Real-time collaborative Excalidraw boards saved as `.excalidraw.svg` files.
- **Obsidian compatibility & Interactive Artifacts**: Open `.canvas` and `.base` files natively, preview PDF/Word/Excel/PowerPoint files, and publish interactive HTML artifacts as first-class pages.
- **Graph, Access Control & Public Sites**: Space and local link graphs, role-based space and inherited page-level access, SSO (OIDC/SAML), audit log, and one-click public documentation sites.

### First-Class MCP Server
Connect Claude Code, Cursor, Codex, ChatGPT, or custom agents over `/mcp` using a personal access token or OAuth 2.1:

```bash
claude mcp add orbia --transport http https://your-orbia-host/mcp \
  --header "Authorization: Bearer <your-token>"
```

Agents operate strictly within the token owner's permissions and support reading/writing pages, journals, tables, boards, forms, bases, spaces, comments, and team skills. See [docs/MCP.md](docs/MCP.md) for the full tool reference.

---

## Development

```bash
npm install
docker compose -f docker-compose.dev.yml up -d
npm run dev
```

Verification commands:

```bash
npm run typecheck
npm test
npm run build
```

For production deployment and environment configuration, see [docs/INSTALL.md](docs/INSTALL.md) and [.env.example](.env.example).

---

## Built on Folio

Orbia began as a fork of [Folio](https://github.com/evergreen-it-dev/folio) (`v0.4.9`, MIT License) — an open-source Git-backed team wiki created by Evergreen and Folio contributors.

We owe our core editing, Git-first storage, real-time collaboration, tables, whiteboards, and MCP foundation to Folio. Orbia diverges from Folio's team-wiki focus to become an **AI-native personal and small-team knowledge workbench**, introducing:

- A **Unified Vault → Space** model with a global **Daily Journal** (`Cmd/Ctrl+J`) as a zero-friction capture entry
- **Desk** and **wide-screen Discussions** to separate synchronous thinking from asynchronous execution
- **File-first Unified Agents** (`.agent/` with `identity.md`, `memory.md`, and `skills/`) so people and AI agents share the same Git-backed memory

Orbia is independently developed and maintained and is not affiliated with or endorsed by the Folio team.

---

## License

Orbia is licensed under the **Orbia Non-Commercial Source-Available License** — see [LICENSE](LICENSE). You may use, modify, and self-host Orbia freely for personal, educational, and non-commercial purposes; commercial use requires a separate license from the copyright holders.

The original upstream Folio portions remain licensed under the MIT License; the original license text and copyright notice are preserved in [LICENSE-FOLIO-MIT](LICENSE-FOLIO-MIT).
