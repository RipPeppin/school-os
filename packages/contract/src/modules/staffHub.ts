import * as z from "zod";
import { apiErrors } from "../errors.ts";
import { api } from "../procedure.ts";
import { PersonId, hasRole, type Person } from "../schemas.ts";

/** A staff identity is never inferred from family participation or from a saved chat. */
export const usesStaffHub = (p: Pick<Person, "roles" | "access">) =>
  !hasRole(p, "student") && (hasRole(p, "teacher") || (hasRole(p, "admin") && p.access.length > 0));

export const MAX_FORWARDED_MESSAGES = 20;
const key = z.string().min(1).max(160);
const title = z.string().trim().min(1).max(120);
const reason = z.string().trim().min(3).max(500);
// All comparisons and date cursors use the same sortable UTC form as toISOString().
const instant = z.iso.datetime({ precision: 3 });
const ids = z.array(PersonId);
const body = z.string().trim().max(8000);
const fileKind = z.enum(["image", "video", "voice", "document"]);
const emoji = z.string().max(32).regex(new RegExp("^\\p{RGI_Emoji}$", "v"));
const file = z.object({
  key: z.string().regex(/^[\w-]+\.[a-z0-9]+$/),
  name: z
    .string()
    .trim()
    .min(1)
    .max(180)
    .regex(/^[^\\/\p{Cc}\p{Bidi_Control}]+$/u),
  type: z.string().max(80),
  caption: z.string().trim().max(300),
});
export type HubFile = z.infer<typeof file>;

export const hubPreferences = z.object({
  layout: z.enum(["inbox", "channels", "chats"]),
  activity: z.boolean(),
  density: z.enum(["compact", "standard", "comfortable"]),
  enterToSend: z.boolean(),
  available: z.enum(["hidden", "available", "busy", "away"]),
  acceptDirect: z.boolean(),
  typing: z.boolean(),
  previews: z.boolean(),
  mutedChannels: z.array(key).max(500),
  favorites: z.array(emoji).max(12),
  snoozeUntil: instant.nullable(),
  quietFrom: z.iso.time({ precision: -1 }).nullable(),
  quietTo: z.iso.time({ precision: -1 }).nullable(),
  pauseInClass: z.boolean(),
});
export type HubPreferences = z.infer<typeof hubPreferences>;
export const hubDefaults: HubPreferences = {
  layout: "inbox",
  activity: false,
  density: "standard",
  enterToSend: true,
  available: "hidden",
  acceptDirect: true,
  typing: true,
  previews: true,
  mutedChannels: [],
  favorites: ["👍", "❤️", "👏", "😊", "✅"],
  snoozeUntil: null,
  quietFrom: null,
  quietTo: null,
  pauseInClass: false,
};
const person = z.object({
  id: PersonId,
  givenName: z.string(),
  familyName: z.string(),
  arabicName: z.string().nullable(),
  title: z.string().nullable(),
  available: hubPreferences.shape.available,
  acceptDirect: z.boolean(),
});
export type HubPerson = z.infer<typeof person>;
const policy = z.object({
  enabled: z.boolean(),
  editMinutes: z.int().min(0).max(525600),
  allowForward: z.boolean(),
  anonymousMinimum: z.int().min(2).max(1000),
  holidays: z.array(z.iso.date()).max(366),
});
export type HubPolicy = z.infer<typeof policy>;
const channelSettings = z.object({
  purpose: z.string().trim().max(280),
  history: z.enum(["year", "joining", "all", "date"]),
  since: z.iso.date().nullable(),
  start: z.enum(["members", "publishers"]),
  reply: z.enum(["members", "publishers"]),
  archived: z.boolean(),
  idleDays: z.int().min(0).max(3650),
});
export type HubChannelSettings = z.infer<typeof channelSettings>;
/** A member may have joined before a date or school-year cutoff, or after it. */
export function widensHistory(current: HubChannelSettings, next: HubChannelSettings) {
  if (current.history === "all") return false;
  return (
    current.history !== next.history ||
    (next.history === "date" && (next.since ?? "") < (current.since ?? ""))
  );
}
const channel = channelSettings.extend({
  id: key,
  name: z.string(),
  kind: z.enum(["staff", "group", "managed", "open"]),
  members: ids,
  joined: z.boolean(),
  canPublish: z.boolean(),
  canManage: z.boolean(),
  canStart: z.boolean(),
  canReply: z.boolean(),
  canLeave: z.boolean(),
  historyFrom: z.string().nullable(),
  // Public listings of open channels have no send token or member list.
  audience: key.or(z.literal("")),
});
export type HubChannel = z.infer<typeof channel>;
const directory = z.object({
  viewerId: PersonId,
  policy,
  preferences: hubPreferences,
  people: z.array(person),
  channels: z.array(channel),
  canCreate: z.boolean(),
  canConfigure: z.boolean(),
  canReview: z.boolean(),
  canRedact: z.boolean(),
  canExport: z.boolean(),
  timeZone: z.string(),
  today: z.iso.date(),
  now: instant,
});
export type HubDirectory = z.infer<typeof directory>;

const poll = z.object({
  question: title,
  mode: z.enum(["one", "many", "yesNoMaybe", "availability"]),
  options: z.array(z.string().trim().min(1).max(100)).min(2).max(20),
  anonymous: z.boolean(),
  changes: z.boolean(),
  suggestions: z.boolean(),
  results: z.enum(["immediate", "voted", "closed", "organiser"]),
  eligible: ids.max(1000),
  closesAt: instant.nullable(),
});
export type HubPoll = z.infer<typeof poll>;
const pollView = poll.omit({ eligible: true }).extend({
  minimum: z.int(),
  mayVote: z.boolean(),
  closed: z.boolean(),
  mine: z.array(z.number()),
  tallies: z.array(z.object({ total: z.int(), voters: ids })).nullable(),
});
const quote = z.object({
  messageId: key,
  passage: z.string().trim().min(1).max(1000),
  sourceEditedAt: instant.nullable().optional(),
});
const channelAddress = z.object({ kind: z.literal("channel"), channelId: key });
const directAddress = z.object({ kind: z.literal("direct"), recipients: ids.min(1).max(30) });
const topicAddress = z.object({ kind: z.literal("topic"), topicId: key });
export const hubAddress = z.discriminatedUnion("kind", [
  channelAddress,
  directAddress,
  topicAddress.extend({
    source: quote.omit({ passage: true }).optional(),
    replyClientId: z.uuid().optional(),
  }),
]);
export type HubAddress = z.infer<typeof hubAddress>;
const target = z.discriminatedUnion("kind", [
  channelAddress.extend({ title: z.string().trim().max(120), audience: key }),
  directAddress,
  topicAddress.extend({ audience: key }),
]);
export type HubTarget = z.infer<typeof target>;
export const hubSend = z.object({
  clientId: z.uuid(),
  senderId: PersonId,
  target,
  body,
  files: z.array(file).max(10),
  quote: quote.nullable(),
  mentions: ids.max(100),
  everyone: z.boolean(),
  poll: poll.nullable(),
  silent: z.boolean(),
  scheduledAt: instant.nullable(),
});
export type HubSend = z.infer<typeof hubSend>;

/** Check the proposed instant when scheduling and the actual instant when delivering. */
export function hubScheduleError(at: string | null, ballot: HubPoll | null, now: string) {
  if (at && at <= now) return "invalidTime";
  if (ballot?.closesAt && ballot.closesAt <= (at ?? now)) return "pollDeadline";
  return null;
}
const reaction = z.object({ emoji: z.string(), count: z.int(), mine: z.boolean() });
const message = z.object({
  id: key,
  seq: z.int(),
  topicId: key,
  authorId: PersonId,
  body: z.string(),
  sentAt: instant,
  files: z.array(file),
  mentions: ids,
  everyone: z.boolean(),
  quote: quote.extend({ authorId: PersonId }).nullable(),
  forwardedBy: PersonId.nullable(),
  originalId: key.nullable(),
  editedAt: instant.nullable(),
  deleted: z.boolean(),
  reactions: z.array(reaction),
  saved: z.boolean(),
  reminder: instant.nullable(),
  pinned: z.boolean(),
  poll: pollView.nullable(),
  canReact: z.boolean(),
  canEdit: z.boolean(),
  canDelete: z.boolean(),
});
export type HubMessage = z.infer<typeof message>;
const topic = z.object({
  id: key,
  channelId: key.nullable(),
  title: z.string(),
  createdBy: PersonId,
  participants: ids,
  audience: key,
  canReply: z.boolean(),
  canManage: z.boolean(),
  canModerate: z.boolean(),
  resolvedAt: instant.nullable(),
  resolvedBy: PersonId.nullable(),
  summary: z.string().nullable(),
  closesAt: instant.nullable(),
  locked: z.boolean(),
  pinned: z.boolean(),
  personalPin: z.boolean(),
  following: z.boolean(),
  muted: z.boolean(),
  readSeq: z.int(),
  unread: z.int(),
  related: z.array(z.object({ id: key, title: z.string() })),
  latest: message.nullable(),
});
export type HubTopic = z.infer<typeof topic>;
const filter = z.enum([
  "all",
  "unread",
  "direct",
  "mentions",
  "groups",
  "replies",
  "followed",
  "saved",
  "reminders",
  "resolved",
  "pins",
  "recent",
  "alerts",
]);
export const hubFilter = z.object({
  channelId: key.optional(),
  topicId: key.optional(),
  filter: filter.optional(),
  phrase: z.string().trim().max(150).optional(),
  authorId: PersonId.optional(),
  from: z.iso.date().optional(),
  until: z.iso.date().optional(),
  file: fileKind.or(z.literal("any")).or(z.literal("poll")).or(z.literal("link")).optional(),
  before: z.int().positive().optional(),
  beforePinned: z.boolean().optional(),
});
export type HubFilter = z.infer<typeof hubFilter>;
const history = z.object({
  topicId: key.optional(),
  anchor: key.optional(),
  day: z.iso.date().optional(),
  firstUnread: z.boolean().optional(),
  before: z.int().positive().optional(),
  after: z.int().positive().optional(),
});
export type HubHistory = z.infer<typeof history>;
const byTopic = z.object({ topicId: key });
const byMessage = z.object({ messageId: key });
const done = z.object({ ok: z.literal(true) });
const endpoint = api.errors({
  FORBIDDEN: {},
  NOT_FOUND: {},
  BAD_REQUEST: apiErrors.BAD_REQUEST,
  CONFLICT: {},
});
const channelChange = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("create"),
    name: title,
    mode: z.enum(["managed", "open"]),
    members: ids.max(1000),
    settings: channelSettings,
  }),
  z.object({
    kind: z.literal("configure"),
    channelId: key,
    settings: channelSettings,
    audience: key,
    discloseHistory: z.boolean(),
  }),
  z.object({
    kind: z.literal("members"),
    channelId: key,
    members: ids.max(1000),
    audience: key,
    discloseHistory: z.boolean(),
  }),
  z.object({ kind: z.literal("join"), channelId: key, join: z.boolean() }),
]);
export type HubChannelChange = z.infer<typeof channelChange>;
const organise = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("resolve"), summary: z.string().trim().max(500) }),
  z.object({ kind: z.literal("reopen") }),
  z.object({ kind: z.literal("rename"), title }),
  z.object({ kind: z.literal("lock"), locked: z.boolean() }),
  z.object({ kind: z.literal("pin"), pinned: z.boolean() }),
  z.object({ kind: z.literal("closeAt"), closesAt: instant.nullable() }),
  z.object({ kind: z.literal("move"), channelId: key, audience: key }),
  z.object({ kind: z.literal("split"), messageId: key, title }),
  z.object({ kind: z.literal("merge"), into: key }),
  z.object({ kind: z.literal("link"), other: key }),
  z.object({ kind: z.literal("promote"), channelId: key, audience: key, title }),
  z.object({
    kind: z.literal("invite"),
    participants: ids.min(1).max(30),
    audience: key,
    discloseHistory: z.literal(true),
  }),
]);
export type HubOrganise = z.infer<typeof organise>;
const action = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("react"), emoji, active: z.boolean() }),
  z.object({ kind: z.literal("save"), saved: z.boolean() }),
  z.object({ kind: z.literal("remind"), at: instant.nullable() }),
  z.object({ kind: z.literal("pin"), pinned: z.boolean() }),
  z.object({ kind: z.literal("edit"), body: body.min(1), editedAt: instant.nullable() }),
  z.object({ kind: z.literal("delete"), reason }),
  z.object({ kind: z.literal("report"), reason }),
  z.object({ kind: z.literal("vote"), choices: z.array(z.int().nonnegative()).max(20) }),
  z.object({ kind: z.literal("suggest"), option: z.string().trim().min(1).max(100) }),
  z.object({ kind: z.literal("closePoll"), closed: z.boolean(), closesAt: instant.nullable() }),
]);
export type HubAction = z.infer<typeof action>;
const state = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("read"), through: z.int().positive() }),
  z.object({ kind: z.literal("unread") }),
  z.object({ kind: z.literal("pin"), active: z.boolean() }),
  z.object({ kind: z.literal("follow"), active: z.boolean() }),
  z.object({ kind: z.literal("mute"), active: z.boolean() }),
  z.object({ kind: z.literal("typing"), active: z.boolean() }),
]);
export type HubStateChange = z.infer<typeof state>;
const page = z.object({ more: z.boolean() });
const timed = z.object({ refreshAfter: z.int().positive().nullable() });
const receipt = z.object({
  topicId: key.nullable(),
  messageId: key.nullable(),
  scheduled: z.boolean(),
});
const scheduleCursor = z.object({ at: instant, clientId: z.uuid() });
const report = z.object({
  id: key,
  messageId: key,
  reportedAt: instant,
  held: z.boolean(),
  reviewed: z.boolean(),
});
const oversight = z.object({
  messageId: key,
  reportId: key.optional(),
  reason,
  purpose: z.enum(["review", "export"]),
});

/** Reads use POST for search and private cursors so URLs and access logs carry no search text. */
export const staffHubProcedures = {
  directory: endpoint.route({ method: "GET", path: "/staff-hub/directory" }).output(directory),
  policy: endpoint.route({ method: "POST", path: "/staff-hub/policy" }).input(policy).output(done),
  preferences: endpoint
    .route({ method: "POST", path: "/staff-hub/preferences" })
    .input(hubPreferences)
    .output(done),
  channel: endpoint
    .route({ method: "POST", path: "/staff-hub/channel" })
    .input(channelChange)
    .output(z.object({ id: key })),
  inbox: endpoint
    .route({ method: "POST", path: "/staff-hub/inbox" })
    .input(hubFilter)
    .output(page.extend({ ...timed.shape, topics: z.array(topic) })),
  activity: endpoint
    .route({ method: "POST", path: "/staff-hub/activity" })
    .input(hubFilter)
    .output(
      page.extend({
        ...timed.shape,
        items: z.array(
          z.object({
            message,
            channelId: key.nullable(),
            title: z.string(),
            decision: z.string().nullable(),
            participants: ids,
            audience: key,
            canReply: z.boolean(),
          }),
        ),
      }),
    ),
  history: endpoint
    .route({ method: "POST", path: "/staff-hub/history" })
    .input(history)
    .output(
      timed.extend({
        topic,
        moveAudiences: z.array(z.string()),
        messages: z.array(message),
        older: z.boolean(),
        newer: z.boolean(),
        typing: ids,
        focus: z.int().nullable(),
      }),
    ),
  resolutions: endpoint
    .route({ method: "POST", path: "/staff-hub/resolutions" })
    .input(byTopic.extend({ before: z.int().positive().optional() }))
    .output(
      page.extend({
        items: z.array(
          z.object({
            id: z.int(),
            resolvedAt: instant,
            resolvedBy: PersonId.nullable(),
            summary: z.string().nullable(),
            reopenedAt: instant,
            reopenedBy: PersonId,
          }),
        ),
      }),
    ),
  send: endpoint.route({ method: "POST", path: "/staff-hub/send" }).input(hubSend).output(receipt),
  organise: endpoint
    .route({ method: "POST", path: "/staff-hub/organise" })
    .input(byTopic.extend({ action: organise }))
    .output(byTopic),
  state: endpoint
    .route({ method: "POST", path: "/staff-hub/state" })
    .input(byTopic.extend({ action: state }))
    .output(done),
  act: endpoint
    .route({ method: "POST", path: "/staff-hub/act" })
    .input(byMessage.extend({ action }))
    .output(done),
  forward: endpoint
    .route({ method: "POST", path: "/staff-hub/forward" })
    .input(
      z.object({
        messageIds: z.array(key).min(1).max(MAX_FORWARDED_MESSAGES),
        topicId: key,
        audience: key,
        clientId: z.uuid(),
      }),
    )
    .output(done),
  destinations: endpoint
    .route({ method: "POST", path: "/staff-hub/destinations" })
    .input(z.object({ addresses: z.array(hubAddress).min(1).max(250) }))
    .output(
      z.array(
        z.object({
          index: z.int(),
          title: z.string(),
          participants: ids,
          channelId: key.nullable(),
          quoteChanged: z.boolean().optional(),
          replySent: z.boolean().optional(),
          mergedInto: key.optional(),
        }),
      ),
    ),
  scheduled: endpoint
    .route({ method: "GET", path: "/staff-hub/scheduled" })
    .input(z.object({ after: scheduleCursor.optional() }).optional())
    .output(
      z.object({
        items: z.array(
          z.discriminatedUnion("kind", [
            z.object({
              kind: z.literal("scheduled"),
              send: hubSend,
              failed: z.boolean(),
              title: z.string(),
            }),
            z.object({ kind: z.literal("unavailable"), clientId: z.uuid() }),
          ]),
        ),
        next: scheduleCursor.nullable(),
      }),
    ),
  reschedule: endpoint
    .route({ method: "POST", path: "/staff-hub/reschedule" })
    .input(z.object({ clientId: z.uuid(), at: instant.nullable(), body }))
    .output(done),
  reports: endpoint
    .route({ method: "GET", path: "/staff-hub/reports" })
    .input(
      z
        .object({ before: report.pick({ id: true, reportedAt: true, reviewed: true }).optional() })
        .optional(),
    )
    .output(z.object({ items: z.array(report), more: z.boolean() })),
  inspect: endpoint
    .route({ method: "POST", path: "/staff-hub/inspect" })
    .input(oversight)
    .output(
      z.object({
        body: z.string(),
        concern: z.string().nullable(),
        files: z.array(file.omit({ key: true })),
        poll: z.object({ question: z.string(), options: z.array(z.string()) }).nullable(),
        reactions: z.array(z.object({ personId: PersonId, emoji: z.string() })),
        revisions: z.array(z.object({ body: z.string(), at: instant })),
        authorId: PersonId,
        sentAt: instant,
        held: z.boolean(),
      }),
    ),
  review: endpoint
    .route({ method: "POST", path: "/staff-hub/review" })
    .input(
      z.object({
        reportId: key,
        reason,
        decision: z.enum(["dismiss", "redact", "hold", "release"]),
      }),
    )
    .output(done),
  pulse: endpoint
    .route({ method: "POST", path: "/staff-hub/pulse" })
    .input(z.object({ after: z.string().max(80), wait: z.boolean(), watch: key.optional() }))
    .output(
      z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("idle"), version: z.string(), typing: z.boolean() }),
        z.object({
          kind: z.literal("updated"),
          version: z.string(),
          enabled: z.boolean(),
          unread: z.int(),
          alerts: z.int(),
          reminders: z.int(),
          latest: z
            .object({
              seq: z.int(),
              messageId: key,
              topicId: key,
              kind: z.enum(["mention", "group", "reply", "direct", "follow"]),
            })
            .nullable(),
          reminder: z.object({ at: instant, messageId: key, topicId: key }).nullable(),
        }),
      ]),
    ),
};
