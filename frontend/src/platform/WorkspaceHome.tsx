import { ArrowRight, BookOpenText, Bot, CalendarClock } from "lucide-react";
import { useAuth } from "../auth/Auth";
import { useMarket } from "../market/api";
import { Heading } from "./shared";

export function WorkspaceHome() {
  const { user } = useAuth(),
    documents = useMarket<{ items: unknown[] }>("/documents"),
    jobs = useMarket<{ items: unknown[] }>("/jobs"),
    usage = useMarket<{ usage: { calls: number }; daily_limit: number }>(
      "/usage",
    );
  return (
    <>
      <Heading
        eyebrow="PERSONAL WORKSPACE"
        title={`Welcome, ${user?.name.split(" ")[0] || "researcher"}`}
      >
        Your sources, research tools and scheduled reports in one place.
      </Heading>
      <div className="platformStats">
        {[
          ["Documents", documents.data?.items.length ?? "—"],
          ["Report schedules", jobs.data?.items.length ?? "—"],
          [
            "AI requests today",
            usage.data
              ? `${usage.data.usage.calls} / ${usage.data.daily_limit}`
              : "—",
          ],
        ].map(([label, value]) => (
          <section className="card panel" key={label}>
            <small>{label}</small>
            <strong>{value}</strong>
          </section>
        ))}
      </div>
      <div className="platformCards">
        {[
          [
            "library",
            "Document library",
            "Upload company reports and notes. Ask questions with source citations.",
            BookOpenText,
          ],
          [
            "agent",
            "AI tools",
            "Search stocks, run screens and propose changes through MCP tools.",
            Bot,
          ],
          [
            "reports",
            "Scheduled reports",
            "Create personal research schedules and inspect each run.",
            CalendarClock,
          ],
        ].map(([key, title, copy, Icon]) => {
          const Glyph = Icon as typeof Bot;
          return (
            <a
              className="card panel platformLaunch"
              href={"#" + key}
              key={key as string}
            >
              <Glyph size={24} />
              <h2>{title as string}</h2>
              <p>{copy as string}</p>
              <span>
                Open workspace <ArrowRight size={15} />
              </span>
            </a>
          );
        })}
      </div>
      <section className="card panel">
        <h2>How your workspace works</h2>
        <p>
          Market prices are shared reference data. Documents, conversations,
          saved accounts, watchlists and reports are scoped to your signed-in
          account. AI changes appear as proposals for your review.
        </p>
        <p>
          Start by saving a few stocks, uploading a source document, and asking
          a focused question.
        </p>
      </section>
    </>
  );
}
