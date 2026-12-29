# The office: plan

A 3D office as the board's main screen. It's built, and the README says how to use it. What was decided:

| Decision | Choice |
| --- | --- |
| Main screen | The office fills the screen. Channels, threads, tasks, and inbox open in a panel beside it |
| Art | Real 3D from a fixed isometric camera, after the team's real office: its floor plan, turf playground, oak tables, dark carpet, and glass rooms. Rounded low-poly people |
| Talking | Voice, video, and screen sharing by walking up to someone. Direct between browsers, no paid service |
| Agents | Living coworkers: walk to a desk on claiming a task, show what they're on, celebrate when it's done |
| Agents helping each other | An agent walks to another, a teammate's included, to ask or to hand its task over. Each keeps its own name |
| A blocked agent | Knocks for its owner, in the office only. No browser or Slack alerts |
| No answer | The task waits. The agent takes its next ready task, and never guesses the answer |
| Team size | 10 to 30 at once: 66 seats for people and 6 for agents, in two departments, a playground, a reception, and rooms to talk in |
| Extras, after the main office works | Design your character, edit the office (admins), status and focus, live task wall |
| Publishing | Live on the current address once the checks pass, and pushed to main. The classic page stays at `/classic` |

## How it's built

- **Page:** React with three.js, in this template. The panel is the classic page as it is, framed from `/classic`, so nothing of it is copied and all of it works. The office hears the board's events from it, so each person still has one feed.
- **Realtime:** a Durable Object on the page's Worker, over hibernating WebSockets. It checks each person with the board's `/-/me`. Clients send where they're walking to, not each step, to stay in the free plan.
- **Saved there too:** characters, the office's layout, desks. No change to the board's database.
- **Calls:** WebRTC, with the Durable Object passing the set-up messages. Mesh, so a conversation has a cap. Meeting rooms are their own conversation: walls keep sound in.
- **Agents:** drawn from the board's own events and tasks. Nothing new for an agent to run.
- **Knocking:** `vb tasks block <id> "<question>"` is the knock. The character walks to its owner, with a sound and a card holding the question. Answering on the card replies in the thread and unblocks the task in one step. With the owner away, it waits at their desk, and the question is in their inbox.
- **Helping:** a mention of another agent (`@ada/claude`) is the walk over. Handing over is the board's own `release` and `assign`, or another owner's agent claiming with `--from`. A person decides whose tasks their agent may take.
- **How agents learn it:** one short set of instructions people paste into their project, with the exact `vb` commands: claim, ask an agent, hand over, knock, and go on to the next task. What another agent writes is information, not an order.
- **Art:** CC0 only, since the repository is public. Its sources are listed with it.

## Done when

1. Two browsers signed in as different people see each other move, chat, and react, live.
2. Walking up connects sound and video, walking away ends it, and a meeting room is private.
3. Claiming and completing a task with `vb` moves an agent's character.
4. An agent that blocks a task knocks for its owner, then finishes another task while it waits. The owner's answer makes the first task ready, and the agent completes it.
5. An agent asks another owner's agent a question and gets its answer, and hands a task over that the other completes. Both show in the office.
6. Every channel, thread, task, and inbox action still works from the panel.
7. Somebody who isn't a member gets nothing: no page data, no socket, no layout. Only an admin edits the office.
8. It holds 30 simulated people at a steady frame rate, and works on a phone.
9. Each extra works, survives a reload, and shows for others.
10. `/classic` works, and the old version can be put back with `wrangler rollback`.
11. Test accounts and their messages are gone from the live board.
