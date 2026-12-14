import { google } from "googleapis";
import { getCalendarAccessToken } from "./token.service.js";
import { emailInput, type Draft } from "./proposals.js";

type Email = Extract<Draft, { kind: "email" }>;
export function encodeMail(input: Email) {
  const { subject, body, to } = emailInput.parse(input);
  const base64 = (value: string) => Buffer.from(value).toString("base64");
  // Fold UTF-8 encoded words on character boundaries, with room for MIME delimiters.
  const words = Array.from(subject).reduce<string[]>(
    (parts, char) => {
      if (Buffer.byteLength(parts[parts.length - 1] + char) > 42)
        parts.push("");
      parts[parts.length - 1] += char;
      return parts;
    },
    [""],
  );
  const message = [
    "To: " + to.join(",\r\n "),
    "Subject: " +
      words.map((word) => "=?UTF-8?B?" + base64(word) + "?=").join("\r\n "),
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    base64(body)
      .match(/.{1,76}/g)!
      .join("\r\n"),
  ].join("\r\n");
  return Buffer.from(message).toString("base64url");
}

export async function sendMail(user: string, draft: Email) {
  const auth = new google.auth.OAuth2();
  auth.setCredentials({ access_token: await getCalendarAccessToken(user) });
  const gmail = google.gmail({ version: "v1", auth });
  const { data } = await gmail.users.messages.send(
    { userId: "me", requestBody: { raw: encodeMail(draft) } },
    { retry: false, timeout: 30000 },
  );
  if (!data.id) throw new Error("Missing Gmail receipt");
  return { messageId: data.id };
}
