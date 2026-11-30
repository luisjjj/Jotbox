import { useEffect, useRef } from "react";
import clsx from "clsx";
import { formatClock } from "@/lib/format";
import { isJunkLine, spokenLines } from "@/lib/transcript";
import type { TranscriptLine } from "@/lib/types";

interface TranscriptViewProps {
  lines: TranscriptLine[];
  interim?: string;
  live?: boolean;
  className?: string;
  onSeek?: (seconds: number) => void;
  emptyLabel?: string;
}

export function TranscriptView({
  lines,
  interim,
  live = false,
  className,
  onSeek,
  emptyLabel = "No spoken words for this session yet.",
}: TranscriptViewProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const stuckRef = useRef(true);
  const visible = spokenLines(lines);
  const shownInterim = interim && !isJunkLine(interim) ? interim : "";
  const speakers = Array.from(
    new Set(visible.map((line) => line.speaker).filter((name): name is string => Boolean(name))),
  );
  // One voice reads best as plain lines. Two voices take a side each, like a
  // chat. Three or more keep one column, with the name carrying the change.
  const threaded = speakers.length > 1;
  const twoSided = speakers.length === 2;
  const sideOf = (speaker?: string) =>
    twoSided && speaker && speakers.indexOf(speaker) === 1 ? "right" : "left";

  useEffect(() => {
    if (!live || !stuckRef.current) return;
    const box = boxRef.current;
    if (!box) return;
    const frame = requestAnimationFrame(() => {
      box.scrollTop = box.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, [lines, interim, live]);

  if (!visible.length && !shownInterim) {
    return (
      <div className={clsx("grid min-h-[9rem] place-items-center px-4 text-center", className)}>
        <p className="max-w-[15rem] text-[15px] leading-6 text-faint">{emptyLabel}</p>
      </div>
    );
  }

  return (
    <div
      ref={boxRef}
      onScroll={(event) => {
        const element = event.currentTarget;
        stuckRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 56;
      }}
      className={clsx("scroll-quiet overflow-y-auto", className)}
      aria-live={live ? "polite" : "off"}
      aria-label="Spoken words"
    >
      {threaded
        ? visible.map((line, index) => {
            const previous = visible[index - 1];
            const showSpeaker = Boolean(line.speaker) && line.speaker !== previous?.speaker;
            const right = sideOf(line.speaker) === "right";
            return (
              <div key={line.id} className={clsx("transcript-thread", right && "is-right")}>
                <div className={clsx("transcript-bubble", right && "is-right")}>
                  <div className={clsx("transcript-bubble-head", right && "is-right")}>
                    {showSpeaker ? <span className="transcript-speaker">{line.speaker}</span> : null}
                    {onSeek && line.at > 0 ? (
                      <button
                        type="button"
                        onClick={() => onSeek(line.at)}
                        className="time-seek rounded text-[11.5px] text-faint transition-colors hover:text-ink"
                        aria-label={`Play from ${formatClock(line.at)}`}
                      >
                        {formatClock(line.at)}
                      </button>
                    ) : line.at > 0 ? (
                      <span className="text-[11.5px] text-faint">{formatClock(line.at)}</span>
                    ) : null}
                  </div>
                  <p className="text-[15.5px] leading-[1.6] text-soft">{line.text}</p>
                </div>
              </div>
            );
          })
        : visible.map((line, index) => {
            const previous = visible[index - 1];
            const showSpeaker = Boolean(line.speaker) && line.speaker !== previous?.speaker;
            return (
              <div key={line.id} className="transcript-line">
                <div className="transcript-time">
                  {onSeek && line.at > 0 ? (
                    <button
                      type="button"
                      onClick={() => onSeek(line.at)}
                      className="time-seek -ml-1 rounded px-1 py-0.5 text-left text-faint transition-colors hover:bg-raised-2 hover:text-ink"
                      aria-label={`Play from ${formatClock(line.at)}`}
                    >
                      {formatClock(line.at)}
                    </button>
                  ) : line.at > 0 ? (
                    formatClock(line.at)
                  ) : (
                    <span className="opacity-0">·</span>
                  )}
                </div>
                <div className="min-w-0">
                  {showSpeaker && <div className="transcript-speaker mb-0.5">{line.speaker}</div>}
                  <p className="text-[15.5px] leading-[1.6] text-soft">{line.text}</p>
                </div>
              </div>
            );
          })}
      {shownInterim &&
        (threaded ? (
          <div className="transcript-thread">
            <div className="transcript-bubble">
              <p className="py-0.5 text-[15.5px] italic leading-[1.6] text-faint">{shownInterim}</p>
            </div>
          </div>
        ) : (
          <div className="transcript-line">
            <div className="transcript-time">
              <span className="live-dot" />
            </div>
            <p className="pt-0.5 text-[15.5px] italic leading-[1.6] text-faint">{shownInterim}</p>
          </div>
        ))}
    </div>
  );
}
