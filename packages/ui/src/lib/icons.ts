// One shape per meaning, used on every screen (docs/design-system.md, "What colour, shape and size mean").
// Pick from here before importing an icon from lucide-react directly, so a shape never means two things.
import {
  BackpackIcon,
  BusIcon,
  CalendarDaysIcon,
  CheckIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  ClipboardCheckIcon,
  ClockIcon,
  FileTextIcon,
  InfoIcon,
  KanbanIcon,
  ListChecksIcon,
  MegaphoneIcon,
  MessageSquareIcon,
  PencilLineIcon,
  SirenIcon,
  SunIcon,
  TriangleAlertIcon,
  UserIcon,
  UsersRoundIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react";

/** Status: always paired with its colour token, so colour is never the only cue. */
export const statusIcon = {
  destructive: CircleAlertIcon,
  warning: TriangleAlertIcon,
  success: CircleCheckIcon,
  info: InfoIcon,
} as const satisfies Record<string, LucideIcon>;

/** Kinds of work (WorkKind in the contract). */
export const workKindIcon = {
  test: ClipboardCheckIcon,
  quiz: ListChecksIcon,
  homework: BackpackIcon,
  classwork: PencilLineIcon,
} as const satisfies Record<string, LucideIcon>;

/** Attendance marks. Colours: present success, absent destructive, tardy warning, excused info. */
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

/** Things people send each other. */
export const messageIcon = {
  announcement: MegaphoneIcon,
  urgent: SirenIcon,
  message: MessageSquareIcon,
} as const satisfies Record<string, LucideIcon>;
