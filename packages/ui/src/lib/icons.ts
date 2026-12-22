// One shape per meaning, used on every screen (docs/design-system.md, "What colour, shape and size mean").
// Pick from here before importing an icon from lucide-react directly, so a shape never means two things.
import {
  BackpackIcon,
  BriefcaseIcon,
  GraduationCapIcon,
  MessageSquareHeartIcon,
  BookOpenIcon,
  CalculatorIcon,
  FlaskConicalIcon,
  GaugeIcon,
  GlobeIcon,
  LanguagesIcon,
  MoonStarIcon,
  NotebookTabsIcon,
  PencilIcon,
  SparklesIcon,
  UserCheckIcon,
  BusIcon,
  BellIcon,
  LibraryIcon,
  NewspaperIcon,
  TrophyIcon,
  CalendarDaysIcon,
  CheckIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotIcon,
  CircleIcon,
  ClipboardCheckIcon,
  ClockIcon,
  FileTextIcon,
  FlagIcon,
  HourglassIcon,
  InfoIcon,
  KanbanIcon,
  LightbulbIcon,
  ListChecksIcon,
  MegaphoneIcon,
  MessageSquareIcon,
  PencilLineIcon,
  PlayIcon,
  SirenIcon,
  SunIcon,
  TriangleAlertIcon,
  UserIcon,
  UsersRoundIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react";

/** Status: always with words, so colour is never the only cue. done and info are gray. */
export const statusIcon = {
  destructive: CircleAlertIcon,
  warning: TriangleAlertIcon,
  done: CircleCheckIcon,
  info: InfoIcon,
} as const satisfies Record<string, LucideIcon>;

/** Kinds of work (WorkKind in the contract). */
export const workKindIcon = {
  test: ClipboardCheckIcon,
  quiz: ListChecksIcon,
  homework: BackpackIcon,
  classwork: PencilLineIcon,
} as const satisfies Record<string, LucideIcon>;

/** Attendance marks. Only absent (destructive) and tardy (warning) add a colour. */
export const attendanceIcon = {
  present: CheckIcon,
  absent: XIcon,
  tardy: ClockIcon,
  excused: FileTextIcon,
} as const satisfies Record<string, LucideIcon>;

/** Calendar event kinds. "exam" is a test, so it shares the test shape. */
export const eventKindIcon = {
  event: CalendarDaysIcon,
  holiday: SunIcon,
  exam: ClipboardCheckIcon,
  due: ClockIcon,
  trip: BusIcon,
  meeting: UsersRoundIcon,
  project: KanbanIcon,
  personal: UserIcon,
} as const satisfies Record<string, LucideIcon>;

/** Project stages. Done is a flag, not a check, because the check means success status. */
export const projectStageIcon = {
  idea: LightbulbIcon,
  doing: PlayIcon,
  waiting: HourglassIcon,
  done: FlagIcon,
} as const satisfies Record<string, LucideIcon>;

/** School subjects (Section.subject). Use `subjectIconFor` so an unknown subject still gets a shape. */
export const subjectIcon: Record<string, LucideIcon> = {
  english: BookOpenIcon,
  math: CalculatorIcon,
  arabic: LanguagesIcon,
  islamic: MoonStarIcon,
  quran: SparklesIcon,
  science: FlaskConicalIcon,
  social: GlobeIcon,
};
export const subjectIconFor = (subject: string): LucideIcon => subjectIcon[subject] ?? PencilIcon;

/** A class's tools. Attendance is a person with a check: the clipboard check already means a test. */
export const classToolIcon = {
  home: GaugeIcon,
  grades: NotebookTabsIcon,
  attendance: UserCheckIcon,
} as const satisfies Record<string, LucideIcon>;

/** Things people send each other. */
export const messageIcon = {
  announcement: MegaphoneIcon,
  urgent: SirenIcon,
  message: MessageSquareIcon,
} as const satisfies Record<string, LucideIcon>;

/** Who wrote, beside the word for it. A family's message takes the message shape, and
 * `staff` is Staff Hub's icon too. */
export const senderIcon = {
  student: GraduationCapIcon,
  staff: BriefcaseIcon,
} as const satisfies Record<string, LucideIcon>;

/** Feedback about the app: the button that sends it and the page that reads it. */
export const feedbackIcon = MessageSquareHeartIcon;

/** Weekly memo categories (MemoCategory in the contract). Neutral, like every category. */
export const memoCategoryIcon = {
  general: NewspaperIcon,
  academics: LibraryIcon,
  events: CalendarDaysIcon,
  athletics: TrophyIcon,
  reminders: BellIcon,
} as const satisfies Record<string, LucideIcon>;

/** How far a class is with a curriculum standard (CoverageState in the contract): the circle fills up. */
export const coverageIcon = {
  assessed: CircleCheckIcon,
  taught: CircleDotIcon,
  planned: CircleDashedIcon,
  notCovered: CircleIcon,
} as const satisfies Record<string, LucideIcon>;
