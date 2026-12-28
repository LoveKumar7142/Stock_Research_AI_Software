import { useEffect, useState, type FormEvent } from "react";
import { FileText, Upload } from "lucide-react";
import { readMarket, sendMarket, useMarket } from "../market/api";
import { Notice } from "../ui";
import { Heading, Sources, type Source } from "./shared";

type Document = {
  id: string;
  name: string;
  format: string;
  status: string;
  issue: string | null;
  chunk_count: number;
  characters: number;
  embedding_model: string | null;
};
type Message = { role: string; content: string; sources: Source[] };

export function DocumentLibrary() {
  const [version, setVersion] = useState(0),
    library = useMarket<{ items: Document[] }>("/documents", version),
    conversations = useMarket<{ items: { id: string; title: string }[] }>(
      "/conversations",
      version,
    );
  const [name, setName] = useState("research-notes.txt"),
    [text, setText] = useState(""),
    [question, setQuestion] = useState(""),
    [selected, setSelected] = useState<string[]>([]),
    [conversation, setConversation] = useState("");
  const [messages, setMessages] = useState<Message[]>([]),
    [busy, setBusy] = useState(""),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [deleting, setDeleting] = useState("");
  const [preview, setPreview] = useState<{
    name: string;
    chunks: { ordinal: number; page: number | null; text: string }[];
  } | null>(null);
  useEffect(() => {
    let active = true;
    if (!conversation) {
      setMessages([]);
      return;
    }
    readMarket<{ messages: Message[] }>("/conversations/" + conversation)
      .then((r) => {
        if (active) setMessages(r.messages);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [conversation]);
  async function action(key: string, work: () => Promise<void>) {
    setBusy(key);
    setError("");
    setNotice("");
    try {
      await work();
      setVersion((v) => v + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  async function upload(file: File) {
    await action("upload", async () => {
      if (file.size > 2 * 1024 * 1024)
        throw new Error("Use a file up to 2 MiB.");
      let content, encoding;
      if (file.name.toLowerCase().endsWith(".pdf")) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        let binary = "";
        for (let i = 0; i < bytes.length; i += 32768)
          binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
        content = btoa(binary);
        encoding = "base64";
      } else {
        content = await file.text();
        encoding = "utf8";
      }
      await sendMarket("/documents", { name: file.name, content, encoding });
      setNotice("Document added. Keyword retrieval is ready.");
    });
  }
  async function ask(e: FormEvent) {
    e.preventDefault();
    await action("chat", async () => {
      const reply = await sendMarket<{
        answer: string;
        kind: string;
        conversation_id: string;
        results: Source[];
      }>("/documents/chat", {
        question,
        document_ids: selected,
        ...(conversation ? { conversation_id: conversation } : {}),
      });
      if (reply.conversation_id === conversation)
        setMessages((m) => [
          ...m,
          { role: "user", content: question, sources: [] },
          { role: "assistant", content: reply.answer, sources: reply.results },
        ]);
      else {
        setConversation(reply.conversation_id);
        const history = await readMarket<{ messages: Message[] }>(
          "/conversations/" + reply.conversation_id,
        );
        setMessages(history.messages);
      }
      setQuestion("");
      if (reply.kind === "extractive")
        setNotice(
          "Showing retrieved passages. Configure the backend AI key for a synthesized answer.",
        );
    });
  }
  return (
    <>
      <Heading eyebrow="GROUNDED RESEARCH" title="Document library">
        Your private documents, cited answers and saved conversations.
      </Heading>
      {(error || library.error) && <Notice>{error || library.error}</Notice>}
      {notice && (
        <div className="platformSuccess" role="status">
          {notice}
        </div>
      )}
      <div className="platformColumns">
        <section className="card panel">
          <h2>
            <Upload size={19} /> Add a source
          </h2>
          <p>
            Text PDFs, TXT, CSV and Markdown. Up to 2 MiB and 200,000 extracted
            characters. Scanned PDFs need OCR first.
          </p>
          <label>
            Upload document
            <input
              disabled={!!busy}
              type="file"
              accept=".pdf,.txt,.csv,.md"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void upload(file);
                e.target.value = "";
              }}
            />
          </label>
          <details>
            <summary>Or paste research notes</summary>
            <form
              className="platformForm"
              onSubmit={(e) => {
                e.preventDefault();
                void action("upload", async () => {
                  await sendMarket("/documents", {
                    name,
                    content: text,
                    encoding: "utf8",
                  });
                  setText("");
                  setNotice("Notes added to your library.");
                });
              }}
            >
              <label>
                Document name
                <input
                  required
                  value={name}
                  maxLength={150}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label>
                Document text
                <textarea
                  rows={6}
                  required
                  minLength={20}
                  maxLength={200000}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
              </label>
              <button className="secondary" disabled={!!busy}>
                Save notes
              </button>
            </form>
          </details>
          <small>
            Uploads are indexed locally for keyword search. Semantic indexing
            sends this document's extracted text to OpenAI when you choose it.
          </small>
        </section>
        <section className="card panel">
          <h2>
            <FileText size={19} /> Your sources
          </h2>
          <p>
            Select sources to restrict chat retrieval. With none selected, your
            whole library is searched.
          </p>
          {!library.data?.items.length && (
            <p className="platformMuted">
              Upload your first document to begin.
            </p>
          )}
          <div className="documentList">
            {library.data?.items.map((doc) => (
              <article key={doc.id}>
                <label className="documentSelect">
                  <input
                    type="checkbox"
                    checked={selected.includes(doc.id)}
                    onChange={(e) =>
                      setSelected((s) =>
                        e.target.checked
                          ? [...s, doc.id]
                          : s.filter((id) => id !== doc.id),
                      )
                    }
                  />
                  <b>{doc.name}</b>
                </label>
                <small>
                  {doc.chunk_count} chunks · {doc.characters.toLocaleString()}{" "}
                  characters · {doc.status.replaceAll("_", " ")}
                </small>
                {doc.issue && <p className="platformError">{doc.issue}</p>}
                <div className="platformActions">
                  <button
                    disabled={!!busy}
                    onClick={() =>
                      void action("preview", async () => {
                        const r = await readMarket<{
                          document: Document;
                          chunks: {
                            ordinal: number;
                            page: number | null;
                            text: string;
                          }[];
                        }>("/documents/" + doc.id);
                        setPreview({ name: r.document.name, chunks: r.chunks });
                      })
                    }
                  >
                    Read source
                  </button>
                  <button
                    disabled={!!busy}
                    onClick={() =>
                      void action(doc.id, async () => {
                        await sendMarket("/documents/" + doc.id + "/index", {});
                        setNotice("Semantic index is ready.");
                      })
                    }
                  >
                    {busy === doc.id ? "Indexing…" : "Index semantically"}
                  </button>
                  <button disabled={!!busy} onClick={() => setDeleting(doc.id)}>
                    Delete
                  </button>
                </div>
                {deleting === doc.id && (
                  <div className="platformActions">
                    <span>
                      Remove document, chunks and related saved citations?
                    </span>
                    <button
                      className="danger"
                      disabled={!!busy}
                      onClick={() =>
                        void action("delete", async () => {
                          await sendMarket(
                            "/documents/" + doc.id,
                            {},
                            "DELETE",
                          );
                          setSelected((s) => s.filter((id) => id !== doc.id));
                          setDeleting("");
                          setPreview(null);
                          setMessages([]);
                        })
                      }
                    >
                      Confirm delete
                    </button>
                    <button onClick={() => setDeleting("")}>Cancel</button>
                  </div>
                )}
              </article>
            ))}
          </div>
        </section>
      </div>
      {preview && (
        <section className="card panel">
          <div className="rowBetween">
            <h2>{preview.name}</h2>
            <button onClick={() => setPreview(null)}>Close source</button>
          </div>
          {preview.chunks.map((c) => (
            <details key={c.ordinal}>
              <summary>
                {c.page ? `Page ${c.page} · ` : ""}Chunk {c.ordinal}
              </summary>
              <p className="platformText">{c.text}</p>
            </details>
          ))}
        </section>
      )}
      <section className="card panel">
        <div className="rowBetween">
          <h2>Chat with your sources</h2>
          <select
            aria-label="Saved conversation"
            value={conversation}
            onChange={(e) => setConversation(e.target.value)}
          >
            <option value="">New conversation</option>
            {conversations.data?.items.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        </div>
        <div className="conversationMessages">
          {messages.map((m, i) => (
            <article className={"conversationMessage " + m.role} key={i}>
              <small>{m.role === "user" ? "YOU" : "RESEARCH ANSWER"}</small>
              <p className="platformText">{m.content}</p>
              <Sources items={m.sources} />
            </article>
          ))}
        </div>
        <form className="platformForm" onSubmit={ask}>
          <label>
            Question about your documents
            <textarea
              required
              maxLength={2000}
              rows={3}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="What risks does this company disclose? Cite the source."
            />
          </label>
          <small>
            With AI configured, relevant passages and conversation context are
            sent to the model. Citations show the page or chunk used.
          </small>
          <button
            className="primary"
            disabled={!!busy || !library.data?.items.length}
          >
            {busy === "chat" ? "Retrieving evidence…" : "Ask documents"}
          </button>
        </form>
        {conversation && (
          <button
            className="linkBtn"
            disabled={!!busy}
            onClick={() =>
              void action("delete-chat", async () => {
                await sendMarket(
                  "/conversations/" + conversation,
                  {},
                  "DELETE",
                );
                setConversation("");
              })
            }
          >
            Delete this conversation
          </button>
        )}
      </section>
    </>
  );
}
