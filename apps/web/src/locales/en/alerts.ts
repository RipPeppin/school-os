export const alerts = {
  homeButton: "Send emergency alert",
  title: "Emergency alert",
  description:
    "A text message to every family's phone, and an urgent notice at the top of the app. The alert does not call 911 or any emergency service.",
  notAllowed: "Only the principal can send emergency alerts.",
  whatHappened: "What happened?",
  template: {
    closure: "Closure",
    lockdown: "Lockdown",
    weather: "Weather",
    earlyDismissal: "Early dismissal",
    allClear: "All clear",
    custom: "Write my own",
  },
  text: {
    closure:
      "{{school}}: School is closed today. Please keep your children at home. We will text again with updates.",
    lockdown:
      "{{school}}: The school is in lockdown. All students are safe inside. Do not come to the school. We will text again soon.",
    weather:
      "{{school}}: Because of the weather, school is closed today. Stay safe. We will text when school reopens.",
    earlyDismissal:
      "{{school}}: School closes early today. Please pick up your children by 12:00 noon.",
    allClear:
      "{{school}}: All clear. The situation is over and everyone is safe. Thank you for your patience.",
  },
  message: "Message",
  textLanguage: "Language of the text",
  length: "{{length}} of {{single}} characters.",
  multiPart_one: "Sends as {{count}} text.",
  multiPart_other:
    "Sends as {{count}} texts per phone. Shorter is cheaper and arrives in one piece.",
  review: "Review and send",
  sendTest: "Send a test to me",
  testSent: "Test sent to your phone.",
  confirmTitle: "Send this alert?",
  confirmReach: "This goes to {{phones}} phones in {{families}} families.",
  staffSee: "Staff see it in the app too, at the top of Home.",
  staffDont:
    "Staff don't see it in the app, except those who may read every notice, such as the office.",
  notInApp: "The notice in the app wasn't posted",
  notInAppFamilies: "Families don't see this message in the app.",
  notInAppStaff:
    "Families and other staff don't see this message in the app. Tell staff another way.",
  notSaved: "This report wasn't saved",
  textsOut: "The texts went out, so don't send the alert again.",
  textsOutAllClear:
    "The texts went out. Home may still say today's alert is open, but don't send “All clear” again.",
  noTexts: "No text was confirmed as sent.",
  notSavedHelp:
    "Keep a note of this report: the school's records won't have it, and Home won't show this alert as still open.",
  notSavedAllClear: "Keep a note of this report: the school's records won't have it.",
  unsure:
    "We can't tell whether the alert you started on {{date}} at {{time}} went out. It may still be going out. Check before you send it again: wait a minute, look for the message on Home, and ask a parent whether the text came.",
  checked: "I've checked, hide this",
  another: "Another alert still needs checking.",
  tryNotSent: "This try wasn't sent, but an earlier one may have gone out.",
  testNotSent: "The test wasn't sent.",
  testUnsure: "We lost the answer, so we can't tell whether the test went out. Check your phone.",
  segments_one: "{{count}} text per phone",
  segments_other: "{{count}} texts per phone",
  cost: "Costs about {{cost}}",
  noMobile_one: "{{count}} family has no mobile number and won't get a text",
  noMobile_other: "{{count}} families have no mobile number and won't get a text",
  optedOut_one: "{{count}} phone has turned off texts from the school",
  optedOut_other: "{{count}} phones have turned off texts from the school",
  cantRecall: "A text can't be recalled once it is sent.",
  sendNow_one: "Send to {{count}} phone",
  sendNow_other: "Send to {{count}} phones",
  sending: "Sending…",
  stillSending:
    "The alert is still being sent. This can take a few minutes. Keep this page open for the report.",
  backToEdit: "Back to edit",
  failed: "The alert wasn't sent. Please try again.",
  reportTitle: "Alert sent",
  sentAt: "Sent at {{time}}",
  stat: {
    sent: "Sent",
    delivered: "Delivered",
    failedCount: "Failed",
    optedOutCount: "Turned off texts",
    noMobileCount: "No mobile number",
  },
  notReached_one: "{{count}} family not reached",
  notReached_other: "{{count}} families not reached",
  notReachedHelp: "Ask the office to phone these families.",
  reason: {
    failed: "Text failed",
    optedOut: "Turned off texts",
    noMobile: "No mobile number",
  },
  allClearReminder: "Remember to send “All clear”",
  allClearHelp: "When the situation is over, tell families so they stop worrying.",
  writeAllClear: "Write “All clear”",
  stillOpen: "Today's alert is still open: “{{message}}”",
  backHome: "Back to home",
};
