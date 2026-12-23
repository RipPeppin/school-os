# What we care about

We started school-os because our local school uses outdated software, and the only other option we found was Canvas. We wanted something more customizable, faster, more intuitive, free and open source, and easy to set up.

These are the core things we are building toward. When a decision is hard, check it against this page.

## The technology should not get in the way

The software is not the point. What happens in the real world is the point. Nobody should spend their time on a phone or a screen trying to figure out what to do or how to use the app. school-os should let people focus on what matters most:

- If you are learning a subject, you are learning that subject.
- If you are discussing with classmates, you are discussing, without things getting lost or confusing.
- If you are taking a quiz, taking it is easy.
- If you are grading, grading is easy.
- If you need to talk with parents, you can talk with parents.
- If you run the school, you get the report you need without hunting for it.

Every screen, every technology choice and every web interface we pick exists to help with that goal.

## Easy for anyone, deep enough for experts

The interface must be extremely intuitive. Anybody should be able to use it, whatever their age: young students, parents, grandparents, teachers, administrators, and people who are not comfortable with technology.

It must also have enough features for advanced users. Simple users should never be slowed down by the features advanced users need.

## Fast, responsive and light

Pages should open quickly and buttons should respond right away, even on inexpensive Chromebooks and phones. Schools should be able to run school-os on modest servers and slow internet connections.

Download only what people need. Reuse information their device already has when it is safe and up to date.

Measure performance throughout development. Test what happens when a whole class opens an assignment at once and when the whole school signs in at the start of the day. Schools should not have to buy faster computers or upgrade their internet connection for everyday tasks.

## Modern design

We want a modern interface that takes the best ideas from the best-designed software today, such as Linear, Apple and Samsung.

## One place, but modular

school-os is an all-in-one solution. A school should be able to run on it: classes, assignments, grades, attendance, messages, calendars and records.

If a school doesn't need everything, it doesn't have to use every module. It turns on only the parts it needs.

## The school decides its own rules

Each school makes its own rules, and school-os follows them. These rules are school settings, or permissions that the school gives to people. They are never fixed in the code:

- who may post, and who reviews or approves
- deadlines and times
- which grades or roles take part
- which kinds of things exist, such as drill kinds, group kinds and categories
- what happens to past records, such as grades in a closed quarter ([#893](https://github.com/Today20092/school-os/issues/893))

school-os comes with sensible defaults, so a new school can start without changing a setting. An admin can change each default later.

Only rules for law, privacy and safety are fixed in the code. For example, a parent sees only their own children's records, and students under 13 cannot message other students ([Privacy rules](privacy.md)). When a rule is fixed, the docs say why.

Before you write a rule into the code, ask: "Is this the school's choice?" If it is, add a setting or a permission with a default. Do not ask the project owner to decide it for every school, and do not stop to wait for an answer: pick a sensible default, build the setting, and tell the owner which default you chose. Ask the owner only when no default is sensible.

### When schools work differently

Ask these questions in order and stop at the first yes:

1. **Is it about law, privacy or safety?** It is the same for every school.
2. **Does the school not do this at all?** It turns that part off, and the part is gone for everyone there ([#836](https://github.com/Today20092/school-os/issues/836)).
3. **Is it the same job with a different answer?** Make it a setting with a good default.
4. **Is it the same goal with a different way of working?** Offer a few ready-made ways to choose from. Build a way only when a real school needs it.
5. **Does only one school need it?** Keep it out of the main app. That school connects its own tool, or we wait until a second school asks.

Lunch shows how this works. A school that orders from a caterer picks "Order ahead" and sets when ordering closes. A school with its own cafeteria picks "Menu only". A school without lunch turns Lunch off ([#830](https://github.com/Today20092/school-os/issues/830)).

## Good defaults, then each person's own choice

We can't know what every teacher, parent, student or office needs to see. So each screen that sums things up, such as Home, starts from a good default and can then be changed:

1. school-os picks a sensible start.
2. The school can change that start for each role, and can say what must always show.
3. Each person can add, hide and move the parts for themselves, and go back to the school's start.

People choose what a screen shows and in what order. How it looks and works stays the same everywhere ([When to use what](design-system.md)), so it stays easy to learn. Emergency alerts always show.

Build such a screen from separate parts that each module supplies ([ADR 0005](adr/0005-small-core-everything-else-a-module.md)), so adding or removing one never means rebuilding the screen.

## Help everyone stay on track

Parents, teachers and students tell us the same thing: they don't know where to find their information, and they don't know what assignments are coming up. school-os should fix that:

- Show clearly and briefly what you have left and what is coming up.
- Show a calendar, and sync it to Google Calendar.
- Send phone notifications to older students and to parents who have phones.
- Send email notifications, and connect to other kinds of notifications.

The goal is to help a school, small or large, run well.

## Easy to host, upgrade and move

school-os should be light and easy to host. Upgrading should be easy, and so should moving a school's data to another server.

## Listen fast, ship often

With AI agents doing much of the building, we can collect feedback quickly and update quickly. Expect many updates, and integrations with other tools when schools need or want them.

## Free and open source

school-os will be free and open source. Later, we plan to offer paid services and customer support for private schools, or any school that wants them.

## The goal

We want school-os to be the best free and open-source school software there is: the best integrations, simple to use, fast and responsive. There should be no reason for a school not to use it, other than a school's own reasons for not wanting to switch.
