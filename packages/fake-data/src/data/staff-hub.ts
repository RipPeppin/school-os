// Generated people only. Never load real student, parent or staff data (AGENTS.md).
// Staff Hub's channels and conversations (issue 754). Work talk between staff only: nothing about a
// named student, and no health or discipline. Times are UTC and before the demo clock opens
// (2026-12-09T15:00:00Z, 10am at the school).
import { PersonId } from "@school-os/contract";
import { DEMO } from "./base.ts";

interface HubSeedMessage {
  id: string;
  authorId: PersonId;
  body: string;
  sentAt: string;
  mentions?: PersonId[];
  /** Emoji to the people who reacted with it. */
  reactions?: Record<string, PersonId[]>;
  /** A named poll: each option with the people who chose it. */
  poll?: { question: string; options: [string, PersonId[]][] };
}

interface HubSeedTopic {
  id: string;
  /** Null for a private chat between `participants`. */
  channelId: string | null;
  participants: PersonId[];
  title: string;
  messages: [HubSeedMessage, ...HubSeedMessage[]];
  pinned?: boolean;
  resolved?: { at: string; by: PersonId; summary: string };
  /** How many of the latest messages a person hasn't read. Other members have read it all. */
  unread: Record<PersonId, number>;
  /** Only these have read it; everyone else sees it as new. Default: every member. */
  readers?: PersonId[];
  /** People alerted about the latest message, as a real send would have. */
  alerts?: [PersonId, "mention" | "direct"][];
}

interface HubSeedChannel {
  id: string;
  name: string;
  kind: "staff" | "group" | "managed" | "open";
  purpose: string;
  owner: PersonId | null;
  /** Who is in it. For All staff and staff groups the school's records decide; this mirrors them. */
  members: PersonId[];
}

export interface StaffHubRecords {
  staffGroup: { id: string; name: string; gradeLevels: number[] };
  channels: HubSeedChannel[];
  topics: HubSeedTopic[];
}

const teacher = DEMO.teacher;
const office = DEMO.office;
const principal = DEMO.principal;
const billing = DEMO.billing;
const assistant = DEMO.assistant;
const leila = DEMO.homeroomTeacher;
const daniel = DEMO.teacherParent;
const staff = (id: string) => PersonId.parse(`staff-${id}`);
const hana = staff("homeroom-0");
const grace = staff("homeroom-1");
const asma = staff("homeroom-3");
const rania = staff("homeroom-5");
const bilal = staff("islamic");
const mona = staff("arabic");
const idris = staff("quran");
const imran = staff("science");
const elif = staff("english");
const james = staff("social");
const maryam = staff("tafseer");

const everyone = [
  hana,
  grace,
  leila,
  asma,
  daniel,
  rania,
  bilal,
  mona,
  idris,
  teacher,
  imran,
  elif,
  james,
  principal,
  office,
  billing,
  assistant,
  maryam,
];
const gradeSix = [teacher, imran, elif, james, bilal, mona];
const math = [teacher, hana, grace, leila, asma, daniel, rania, principal];
const front = [office, billing, principal];
const events = [office, principal, teacher, leila, daniel, mona, idris, elif, assistant];
const facilities = [office, billing, principal, teacher, leila, imran];

/** A line is who, what, when (month-day and UTC time) and anything that hangs on it. */
type Line = [PersonId, string, string, Pick<HubSeedMessage, "mentions" | "reactions" | "poll">?];
const at = (when: string) => `2026-${when.replace(" ", "T")}:00.000Z`;

function topic(
  id: string,
  channelId: string,
  title: string,
  [first, ...rest]: [Line, ...Line[]],
  extra: Partial<HubSeedTopic> = {},
): HubSeedTopic {
  const message = ([authorId, body, when, more]: Line, i: number): HubSeedMessage => ({
    id: `demo-message-${id}-${i}`,
    authorId,
    body,
    sentAt: at(when),
    ...more,
  });
  return {
    id: `demo-${id}`,
    channelId,
    participants: [],
    title,
    messages: [message(first, 0), ...rest.map((line, i) => message(line, i + 1))],
    unread: {},
    ...extra,
  };
}

const chat = (
  id: string,
  participants: PersonId[],
  lines: [Line, ...Line[]],
  extra: Partial<HubSeedTopic> = {},
): HubSeedTopic => ({
  ...topic(id, "", "", lines, extra),
  channelId: null,
  participants: participants.toSorted(),
});

/** The two short conversations the browser checks and server tests are written against. */
function example(
  id: string,
  channelId: string,
  title: string,
  authorId: PersonId,
  body: string,
  when: string,
  readers: PersonId[],
): HubSeedTopic {
  return {
    id: `demo-${id}`,
    channelId,
    participants: [],
    title,
    messages: [{ id: `demo-message-${id}`, authorId, body, sentAt: at(when) }],
    unread: {},
    readers,
  };
}

const channel = (
  id: string,
  name: string,
  kind: HubSeedChannel["kind"],
  owner: PersonId | null,
  members: PersonId[],
  purpose: string,
): HubSeedChannel => ({ id, name, kind, owner, members, purpose });

export function buildStaffHub(): StaffHubRecords {
  const channels = [
    channel("staff", "", "staff", null, everyone, "News and requests for everyone on staff."),
    channel(
      "group:demo-grade-six",
      "",
      "group",
      null,
      gradeSix,
      "Cover, test dates and plans for the grade 6 teachers.",
    ),
    channel(
      "demo-math",
      "Math",
      "managed",
      teacher,
      math,
      "Math teaching from kindergarten to grade 12.",
    ),
    channel(
      "demo-office",
      "Front office",
      "managed",
      office,
      front,
      "Front desk, forms, supplies and bills.",
    ),
    channel(
      "demo-events",
      "Events",
      "open",
      office,
      events,
      "Concerts, competitions, trips and open evenings. Anyone on staff may join.",
    ),
    channel(
      "demo-facilities",
      "Facilities",
      "managed",
      office,
      facilities,
      "Rooms, repairs, buses and bookings.",
    ),
  ];

  const topics: HubSeedTopic[] = [
    topic(
      "welcome",
      "staff",
      "Winter term dates and dismissal times",
      [
        [
          principal,
          "Assalamu alaikum everyone. The dates for the rest of this month:\n- Friday 11: parent–teacher conferences from 1pm\n- Saturday 12: Qur'an recitation competition\n- Thursday 17: science fair\n- Friday 18: noon dismissal\n- Monday 21: winter break begins\n\nPlease check your own classes against these and tell the office about any clash. JazakAllahu khayran for all the work this term.",
          "12-01 13:05",
          { reactions: { "❤️": [teacher, leila, mona, office], "👍": [imran, elif, daniel] } },
        ],
        [office, "I've put them all on the school calendar.", "12-01 14:20"],
      ],
      { pinned: true },
    ),
    topic(
      "jumuah",
      "staff",
      "Jumu'ah setup rota",
      [
        [
          bilal,
          "Who can help roll out the prayer mats in the gym on Fridays? Ten minutes before the adhan is plenty.",
          "12-02 17:40",
        ],
        [james, "I'm free then. Count me in.", "12-02 18:02"],
        [idris, "Me too, every other week.", "12-02 19:15"],
        [bilal, "Wonderful. I'll post the rota on the gym door.", "12-03 12:30"],
      ],
      {
        resolved: {
          at: at("12-03 12:35"),
          by: bilal,
          summary: "James helps every week and Idris every other week. Rota is on the gym door.",
        },
      },
    ),
    topic("potluck", "staff", "Staff potluck before the break", [
      [
        asma,
        "Shall we do a staff potluck on Thursday the 17th? I'll bring biryani.",
        "12-04 16:10",
        { reactions: { "👏": [leila, grace, rania, bilal], "😊": [teacher] } },
      ],
      [grace, "Yes please! I can do fruit and a cake.", "12-04 16:45"],
      [mona, "سأحضر الحمص والخبز إن شاء الله", "12-04 17:05"],
      [office, "I'll order plates and cups.", "12-07 13:00"],
    ]),
    topic("copier", "demo-office", "Copier is out of toner", [
      [billing, "The big copier says toner is empty. Do we have a spare?", "12-07 14:10"],
      [office, "Bottom shelf of the supply cupboard. I'll order two more today.", "12-07 14:25"],
      [billing, "Found it, thank you.", "12-07 14:31", { reactions: { "✅": [office] } }],
    ]),
    topic(
      "purchase",
      "demo-office",
      "Receipts for classroom supplies",
      [
        [
          billing,
          "Please collect receipts for classroom supplies by Wednesday so I can close the month.",
          "12-03 15:00",
        ],
        [office, "I'll remind the teachers at the desk.", "12-03 15:20"],
        [principal, "Anything over $100 comes to me first, as usual.", "12-03 20:05"],
      ],
      { unread: { [principal]: 0, [office]: 1 } },
    ),
    topic(
      "projector",
      "demo-facilities",
      "Projector in Room 204 keeps cutting out",
      [
        [
          teacher,
          "The projector in Room 204 goes black every few minutes. Restarting it helps for a little while.",
          "12-02 14:05",
        ],
        [imran, "Mine did that last year. It was the cable, not the projector.", "12-02 14:30"],
        [
          office,
          "I've swapped in a new HDMI cable. Can you try it tomorrow morning?",
          "12-02 21:10",
          { reactions: { "👍": [teacher] } },
        ],
        [teacher, "Two full lessons with no problem. Thank you!", "12-03 16:40"],
      ],
      {
        resolved: {
          at: at("12-03 16:45"),
          by: teacher,
          summary: "It was the HDMI cable. Office replaced it; no spare projector needed.",
        },
      },
    ),
    topic(
      "bus",
      "demo-facilities",
      "Bus for the grade 7 museum trip",
      [
        [
          office,
          "The bus company has confirmed Tuesday the 15th: leaving 8:30, back by 2:30.",
          "12-04 13:45",
        ],
        [imran, "Is that one bus or two?", "12-04 14:00"],
        [office, "One. There's room for the class and four adults.", "12-04 14:12"],
      ],
      {
        resolved: {
          at: at("12-07 13:10"),
          by: office,
          summary: "One bus booked for the 15th, 8:30 to 2:30, with room for four adults.",
        },
      },
    ),
    topic("rooms", "demo-facilities", "Booking the library for conferences", [
      [
        leila,
        "Could I have the library on Friday afternoon for conferences? My room gets very warm.",
        "12-07 19:20",
      ],
      [office, "It's yours from 1 to 3. Imran has it after that.", "12-07 20:05"],
      [imran, "Works for me.", "12-07 20:40", { reactions: { "✅": [leila] } }],
    ]),
    topic(
      "heating",
      "demo-facilities",
      "Heating in the gym",
      [
        [
          imran,
          "The gym was cold at assembly this morning. Can someone check the thermostat?",
          "12-08 14:30",
        ],
        [billing, "The service visit is booked for Thursday.", "12-08 18:00"],
      ],
      { unread: { [office]: 2 } },
    ),
    topic(
      "concert",
      "demo-events",
      "Winter concert: Wednesday the 16th",
      [
        [
          mona,
          "The nasheed group will be ready for the winter concert. We need the hall from 5pm and two microphones.",
          "12-02 18:30",
          { reactions: { "❤️": [office, elif, leila], "👏": [principal, idris] } },
        ],
        [office, "Hall is booked from 5. I'll test both microphones on Monday.", "12-03 13:15"],
        [elif, "My students can read two short poems between the songs.", "12-04 15:50"],
        [idris, "And a short recitation to open, in sha Allah.", "12-04 18:20"],
        [daniel, "I can do chairs straight after school. Any volunteers to help?", "12-08 21:00"],
        [teacher, "I'll help with chairs.", "12-08 21:25", { reactions: { "👍": [daniel] } }],
      ],
      { pinned: true },
    ),
    topic("snacks", "demo-events", "Refreshments for the concert", [
      [
        office,
        "Please vote so I can order by Friday.",
        "12-07 16:00",
        {
          poll: {
            question: "What should we serve at the concert?",
            options: [
              ["Dates and coffee", [principal, idris]],
              ["Cookies and juice", [leila, daniel, elif]],
              ["Both", [mona, assistant]],
            ],
          },
        },
      ],
      [elif, "Whatever we pick, extra napkins please!", "12-07 17:30"],
    ]),
    topic("science-fair", "demo-events", "Judges for the science fair", [
      [elif, "I can judge on the 17th after second period. Who else?", "12-08 15:10"],
      [leila, "I can take the lower grades.", "12-08 15:35"],
      [principal, "I'll join for the last hour.", "12-08 19:45", { reactions: { "👏": [elif] } }],
    ]),
    topic(
      "math-january",
      "demo-math",
      "January placement check",
      [
        [
          teacher,
          "I'd like a short, ungraded check in the first week of January so we know where everyone is after the break. Fifteen minutes, one page. Any objections or ideas?",
          "12-07 21:15",
        ],
        [asma, "Good idea. Can we keep the same page for grades 3 to 5?", "12-08 22:10"],
        [
          daniel,
          "Happy to. I can draft the fractions section this weekend.",
          "12-09 12:40",
          { reactions: { "👍": [asma] } },
        ],
      ],
      { unread: { [teacher]: 2 } },
    ),
    topic("math-blocks", "demo-math", "Where are the fraction blocks?", [
      [grace, "Has anyone got the fraction blocks?", "12-08 13:20"],
      [hana, "Me, sorry! They'll be back in the cupboard by lunch.", "12-08 13:48"],
      [grace, "No rush, I need them Thursday.", "12-08 14:00"],
    ]),
    topic(
      "math-club",
      "demo-math",
      "Math club after the break",
      [
        [
          rania,
          "Several of my fifth graders are asking for a math club. Would Mondays after school work?",
          "12-03 21:30",
        ],
        [teacher, "Mondays are soccer for me. Could it be Tuesdays?", "12-03 22:00"],
        [rania, "Tuesdays it is.", "12-04 13:05"],
      ],
      {
        resolved: {
          at: at("12-04 13:10"),
          by: rania,
          summary: "Math club meets on Tuesdays after school, starting in January.",
        },
      },
    ),
    topic(
      "tests-six",
      "group:demo-grade-six",
      "Grade 6 test dates before the break",
      [
        [
          elif,
          "Let's not give them three tests on one day. I have English on Monday the 14th.",
          "12-07 20:10",
        ],
        [james, "Social Studies on Tuesday the 15th for me.", "12-08 13:30"],
        [
          imran,
          "Science can take Thursday the 17th. @Sara Mansour, does Wednesday the 16th work for math?",
          "12-09 13:50",
          { mentions: [teacher] },
        ],
      ],
      { unread: { [teacher]: 1 }, alerts: [[teacher, "mention"]] },
    ),
    topic("hallway", "group:demo-grade-six", "Display board in the grade 6 hallway", [
      [mona, "لوحة العرض في ممر الصف السادس جاهزة لأعمال الطلاب. من يريد ركنًا؟", "12-04 14:20"],
      [bilal, "The left corner for Islamic Studies, please.", "12-04 14:55"],
      [teacher, "I'll take whatever is left for the ratio posters.", "12-04 20:15"],
    ]),
    example(
      "cover",
      "group:demo-grade-six",
      "Lunch duty",
      teacher,
      "Could someone cover the courtyard on Thursday? I can take Friday instead.",
      "12-09 12:15",
      [],
    ),
    example(
      "library",
      "staff",
      "Library returns",
      office,
      "Please bring the reading boxes to the library before lunch.",
      "12-09 13:15",
      [teacher],
    ),
    chat(
      "chat-elif",
      [teacher, elif],
      [
        [teacher, "Do you still have the extra chart paper?", "12-08 19:00"],
        [elif, "Yes, a whole roll.", "12-08 19:20"],
        [elif, "I left it on your desk. Coffee is on me tomorrow ☕", "12-09 14:05"],
      ],
      { unread: { [teacher]: 1 }, alerts: [[teacher, "direct"]] },
    ),
    chat(
      "chat-assistant",
      [teacher, assistant],
      [
        [assistant, "Shall I set out the group tables before period two?", "12-08 13:05"],
        [teacher, "Yes please, four groups.", "12-08 13:12", { reactions: { "👍": [assistant] } }],
      ],
    ),
    chat(
      "chat-principal",
      [principal, office],
      [
        [principal, "Can you print the conference schedule for the front desk?", "12-08 20:30"],
        [office, "Done. Two copies, one by the door.", "12-08 21:00"],
      ],
    ),
    chat(
      "chat-billing",
      [office, billing],
      [
        [billing, "The hall microphone receipt is in your tray.", "12-07 18:15"],
        [office, "Got it, thanks.", "12-07 18:40"],
      ],
    ),
    chat(
      "chat-concert",
      [teacher, mona, idris],
      [
        [mona, "Rehearsal moves to Thursday after Asr. Does that suit you both?", "12-07 15:30"],
        [idris, "Suits me.", "12-07 16:05"],
        [teacher, "Fine by me. I'll bring the programme draft.", "12-07 16:20"],
        [mona, "ممتاز، جزاكم الله خيرًا", "12-07 16:25", { reactions: { "❤️": [teacher, idris] } }],
      ],
    ),
  ];

  return {
    staffGroup: { id: "demo-grade-six", name: "Grade 6 team", gradeLevels: [6] },
    channels,
    topics,
  };
}
