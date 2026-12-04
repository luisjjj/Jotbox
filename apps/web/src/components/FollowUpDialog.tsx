import { useEffect, useState } from "react";
import { Copy, Loader2, Mail, MessageSquare, Send, Wand2 } from "lucide-react";
import clsx from "clsx";
import { toast } from "react-hot-toast";
import { Modal } from "./Modal";
import { PaywallDialog } from "./Paywall";
import {
  CHANNEL_LABEL,
  LANGUAGE_LABEL,
  draftFollowUp,
  localFollowUp,
  splitEmailDraft,
  type FollowUpChannel,
  type FollowUpLanguage,
} from "@/lib/followUp";
import { api, ApiError } from "@/lib/api";
import posthog, { posthogEnabled } from "@/lib/posthog";
import { ensurePro, usePlan } from "@/lib/usageStore";
import type { Session } from "@/lib/types";

const CHANNELS: FollowUpChannel[] = ["whatsapp", "email", "recap"];
const LANGUAGES: FollowUpLanguage[] = ["english", "pidgin"];

export function FollowUpDialog({
  session,
  open,
  onClose,
  initialChannel = "whatsapp",
}: {
  session: Session;
  open: boolean;
  onClose: () => void;
  initialChannel?: FollowUpChannel;
}) {
  const [channel, setChannel] = useState<FollowUpChannel>("whatsapp");
  const [language, setLanguage] = useState<FollowUpLanguage>("english");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [paywall, setPaywall] = useState(false);
  const [recipients, setRecipients] = useState("");
  const [gmailReady, setGmailReady] = useState(false);
  const [sending, setSending] = useState(false);
  const { pro, loaded: planLoaded } = usePlan();
  const proUi = pro || !planLoaded;

  useEffect(() => {
    if (!open) return;
    setChannel(initialChannel);
    setRecipients("");
  }, [open, initialChannel]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    api
      .integrations()
      .then((status) => {
        if (!active) return;
        const gmail = status.providers.find((provider) => provider.provider === "gmail");
        setGmailReady(Boolean(gmail?.connected && !gmail.needsReconnect));
      })
      .catch(() => {
        if (active) setGmailReady(false);
      });
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setText(localFollowUp(session, channel, language).text);
  }, [open, session, channel, language]);

  const draft = async () => {
    const isPro = await ensurePro();
    if (isPro === false) {
      setPaywall(true);
      return;
    }
    setBusy(true);
    try {
      const result = await draftFollowUp({ session, channel, language });
      setText(result.text);
      if (posthogEnabled) posthog.capture("follow_up_drafted", { channel, language });
    } catch (error) {
      if (error instanceof ApiError && error.status === 402) {
        setPaywall(true);
      } else {
        toast.error("JotBox could not write that just now. The draft from your notes is still here.");
      }
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Draft copied");
    } catch {
      toast.error("Copy failed. Select the text and copy it.");
    }
  };

  const parsedRecipients = recipients
    .split(/[\s,;]+/)
    .map((value) => value.trim())
    .filter(Boolean);
  const validRecipients = parsedRecipients.filter((value) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value));
  const recipientsOkay = parsedRecipients.length > 0 && validRecipients.length === parsedRecipients.length;

  const send = async () => {
    if (!text.trim()) return;
    if (posthogEnabled) posthog.capture("follow_up_sent", { channel, language });
    if (channel === "email") {
      const { subject, body } = splitEmailDraft(text, `${session.title}: recap`);
      if (gmailReady) {
        if (!recipientsOkay) {
          toast.error("Add a valid email address for each recipient.");
          return;
        }
        setSending(true);
        try {
          await api.sendFollowUpEmail({
            sessionId: session.id,
            to: validRecipients.slice(0, 5),
            subject,
            text: body,
          });
          toast.success("Sent from your Gmail");
          onClose();
        } catch (error) {
          if (error instanceof ApiError && error.status === 402) setPaywall(true);
          else toast.error(error instanceof Error ? error.message : "Gmail could not send that.");
        } finally {
          setSending(false);
        }
        return;
      }
      window.location.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      return;
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  };

  return (
    <>
    <Modal
      open={open}
      onClose={onClose}
      title="Send the follow-up"
      description="A short recap you can put in the group chat or an email. You can edit it before it goes."
      wide
    >
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <div className="seg">
            {CHANNELS.map((item) => (
              <button
                key={item}
                type="button"
                className="seg-item"
                data-active={channel === item}
                onClick={() => setChannel(item)}
              >
                {CHANNEL_LABEL[item]}
              </button>
            ))}
          </div>
          <div className="seg">
            {LANGUAGES.map((item) => (
              <button
                key={item}
                type="button"
                className="seg-item"
                data-active={language === item}
                onClick={() => setLanguage(item)}
              >
                {LANGUAGE_LABEL[item]}
              </button>
            ))}
          </div>
        </div>

        <textarea
          className="field min-h-[240px] resize-y text-[14.5px] leading-6"
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-label="Follow-up draft"
        />

        {channel === "email" && (
          <div>
            <label
              className="mb-1.5 block text-[12.5px] font-medium text-soft"
              htmlFor="follow-up-recipients"
            >
              Send to
            </label>
            <input
              id="follow-up-recipients"
              className="field"
              value={recipients}
              onChange={(event) => setRecipients(event.target.value)}
              placeholder="ada@example.com, tunde@example.com"
              autoComplete="off"
              spellCheck={false}
            />
            <p className="mt-1.5 text-[12px] leading-4 text-faint">
              {gmailReady ? (
                "Sent from your connected Gmail. Up to five addresses."
              ) : (
                <>
                  To send straight from Gmail, connect it in{" "}
                  <a className="underline decoration-line underline-offset-2" href="/account">
                    Account
                  </a>
                  . For now this opens your mail app.
                </>
              )}
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            className="btn btn-line btn-sm"
            onClick={() => void draft()}
            disabled={busy}
            title={proUi ? "Write a fresh draft with JotBox" : "AI drafting is part of Pro"}
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
            Write with JotBox
            {!proUi && <span className="chip !min-h-0 !px-1.5 !py-0 text-[10.5px] uppercase tracking-[0.08em]">Pro</span>}
          </button>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={clsx("btn btn-line btn-sm", !text.trim() && "opacity-50")}
              onClick={() => void copy()}
              disabled={!text.trim()}
            >
              <Copy className="h-3.5 w-3.5" />
              Copy
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void send()}
              disabled={!text.trim() || sending || (channel === "email" && gmailReady && !recipientsOkay)}
            >
              {sending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : channel === "email" ? (
                <Mail className="h-3.5 w-3.5" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              {channel === "email" ? (gmailReady ? "Send with Gmail" : "Open email") : channel === "whatsapp" ? "Open WhatsApp" : "Share recap"}
            </button>
          </div>
        </div>
        <p className="flex items-start gap-1.5 text-[12.5px] leading-5 text-faint">
          <MessageSquare className="mt-0.5 h-3 w-3 flex-none" />
          {proUi
            ? "JotBox only draws from this session. Check names and dates before you send it to anyone outside the room."
            : "The draft from your notes is free to edit and send. Pro lets JotBox write a fresh one."}
        </p>
      </div>
    </Modal>
    <PaywallDialog
      open={paywall}
      onClose={() => setPaywall(false)}
      title="AI follow-up drafts are part of Pro"
      description="The draft built from your notes stays free. Pro lets JotBox rewrite it for WhatsApp, email or a plain recap."
    />
    </>
  );
}
