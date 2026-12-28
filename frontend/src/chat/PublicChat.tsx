import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent,
} from "react";
import { ArrowUp, Bot, Sparkles, X } from "lucide-react";
import { sendMarket } from "../market/api";
import "./chatWidget.css";

type Message = { role: "user" | "assistant"; content: string };
type ChatSession = { messages: Message[]; question: string };
const sessionKey = "stock-intelligence:public-chat";

function readChatSession(): ChatSession {
  try {
    const saved = JSON.parse(sessionStorage.getItem(sessionKey) ?? "null");
    if (
      saved &&
      typeof saved.question === "string" &&
      Array.isArray(saved.messages) &&
      saved.messages.every(
        (message: Message | null) =>
          message &&
          (message.role === "user" || message.role === "assistant") &&
          typeof message.content === "string",
      )
    ) {
      return { messages: saved.messages, question: saved.question };
    }
  } catch {
    // The widget can still run when browser storage is unavailable.
  }
  return { messages: [], question: "" };
}

type Point = { x: number; y: number };
const size = 56;
const inset = 12;
const viewport = () => ({ x: window.innerWidth, y: window.innerHeight });
const clamp = (value: number, low: number, high: number) =>
  Math.min(Math.max(low, high), Math.max(low, value));

export function PublicChat() {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<Point | null>(null);
  const [screen, setScreen] = useState(viewport);
  const gesture = useRef<{
    start: Point;
    origin: Point;
    moved: boolean;
  } | null>(null);
  const suppressClick = useRef(false);
  const widget = useRef<HTMLDivElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const [{ messages, question }, setChat] = useState(readChatSession);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const x = clamp(
    position?.x ?? screen.x - size - 20,
    inset,
    screen.x - size - inset,
  );
  const y = clamp(
    position?.y ?? screen.y - size - 20,
    inset,
    screen.y - size - inset,
  );
  const width = Math.min(340, screen.x - inset * 2);
  const height = Math.min(400, screen.y - inset * 2);
  const panelX = clamp(x + size - width, inset, screen.x - width - inset);
  const panelY = clamp(
    y >= (screen.y - size) / 2 ? y - height - 10 : y + size + 10,
    inset,
    screen.y - height - inset,
  );

  useEffect(() => {
    const resize = () => setScreen(viewport());
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  useEffect(() => {
    if (!open) return;
    input.current?.focus({ preventScroll: true });
    const dismissOutside = (event: Event) => {
      if (
        event.target instanceof Node &&
        !widget.current?.contains(event.target)
      )
        setOpen(false);
    };
    document.addEventListener("pointerdown", dismissOutside, true);
    document.addEventListener("wheel", dismissOutside, {
      capture: true,
      passive: true,
    });
    return () => {
      document.removeEventListener("pointerdown", dismissOutside, true);
      document.removeEventListener("wheel", dismissOutside, true);
    };
  }, [open]);
  useEffect(() => {
    if (open) end.current?.scrollIntoView({ block: "nearest" });
  }, [open, messages, busy, error]);
  useEffect(() => {
    try {
      sessionStorage.setItem(
        sessionKey,
        JSON.stringify({ messages, question }),
      );
    } catch {
      // Keep the active conversation available in memory.
    }
  }, [messages, question]);

  function move(event: PointerEvent<HTMLButtonElement>) {
    const drag = gesture.current;
    if (!drag) return;
    const dx = event.clientX - drag.start.x;
    const dy = event.clientY - drag.start.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    setPosition({
      x: clamp(drag.origin.x + dx, inset, screen.x - size - inset),
      y: clamp(drag.origin.y + dy, inset, screen.y - size - inset),
    });
  }

  function close() {
    setOpen(false);
    launcher.current?.focus({ preventScroll: true });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = question.trim();
    if (!content || busy) return;
    setBusy(true);
    setError("");
    try {
      const { answer } = await sendMarket<{ answer: string }>("/chat", {
        question: content,
        history: messages.slice(-8).map((message) => ({
          ...message,
          content: message.content.slice(0, 4000),
        })),
      });
      setChat({
        question: "",
        messages: [
          ...messages,
          { role: "user", content },
          { role: "assistant", content: answer },
        ],
      });
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      ref={widget}
      className="chatWidget"
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) close();
      }}
    >
      <button
        ref={launcher}
        type="button"
        className="chatLauncher"
        style={{ left: x, top: y }}
        aria-label={open ? "Close chatbot" : "Open chatbot"}
        aria-expanded={open}
        title="Click to chat, drag to move"
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return;
          suppressClick.current = false;
          gesture.current = {
            start: { x: event.clientX, y: event.clientY },
            origin: { x, y },
            moved: false,
          };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={move}
        onPointerUp={() => {
          suppressClick.current = !!gesture.current?.moved;
        }}
        onLostPointerCapture={() => {
          if (gesture.current?.moved) suppressClick.current = true;
          gesture.current = null;
        }}
        onClick={(event) => {
          if (event.detail && suppressClick.current) {
            suppressClick.current = false;
            return;
          }
          setOpen((value) => !value);
        }}
      >
        <Bot size={28} aria-hidden="true" />
        <Sparkles className="chatLauncherSpark" size={14} aria-hidden="true" />
      </button>
      {open && (
        <section
          className="chatPopup"
          aria-label="Chatbot"
          style={{ left: panelX, top: panelY, width, height }}
        >
          <header className="chatPopupHeader">
            <span className="chatMascot">
              <Bot size={19} aria-hidden="true" />
            </span>
            <strong>Chatbot</strong>
            <button type="button" onClick={close} aria-label="Minimize chatbot">
              <X size={19} />
            </button>
          </header>
          <div className="chatFeed" role="log" aria-label="Conversation">
            {messages.length === 0 && (
              <p className="chatBubble assistant">Hey! What’s on your mind?</p>
            )}
            {messages.map((message, index) => (
              <p key={index} className={"chatBubble " + message.role}>
                {message.content}
              </p>
            ))}
            {busy && <p className="chatBubble assistant">Thinking…</p>}
            {error && (
              <p className="chatError" role="alert">
                {error}
              </p>
            )}
            <div ref={end} />
          </div>
          <form className="chatComposer" onSubmit={submit}>
            <textarea
              ref={input}
              aria-label="Your question"
              placeholder="Ask me anything…"
              value={question}
              onChange={(event) => {
                const question = event.target.value;
                setChat((chat) => ({ ...chat, question }));
              }}
              readOnly={busy}
              required
              maxLength={2000}
              rows={1}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <button
              type="submit"
              aria-label="Send message"
              disabled={busy || !question.trim()}
            >
              <ArrowUp size={18} aria-hidden="true" />
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
