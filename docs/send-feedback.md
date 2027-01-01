# Send feedback

For the few players the owner picks. A button in the top row of every screen takes a picture of that screen. They circle what they mean, say what should change and send it. An answer puts a number on the button. They read it in the game, and say Looks good or Not yet.

Nobody else sees a trace of it: without a private link nothing shows, nothing extra loads and the server is never asked.

## Private links

- A link is `https://<site>/#feedback=<key>`. The part after `#` never reaches a server. A script in the page's head (`takeLink.ts`) takes it out of the address before the router runs. The key stays on that device. The database keeps only its SHA-256.
- The owner adds and removes people in the game: Settings, Help and account, Who can send feedback. Each link is shown once. Removing someone stops their links at once.
- An iPhone keeps a Home Screen icon apart from Safari, so a link opened in Safari doesn't work in the icon.

## Database

[Migration 0008](../supabase/migrations/0008_sudoku_feedback.sql) adds three tables and their functions, and changes nothing else. The tables have no policies and no grants. Every function starts by checking the key. Run the [SQL checks](../supabase/tests/sudoku_feedback.sql) on a throwaway database. The live and the test site share the database, and each item says which of them it came from.

The first owner, and the desk (whoever works on the game and answers), can't be added in the game. Put them in by hand, with fingerprints only, never a key:

```sql
insert into public.sudoku_feedback_people (name, role, key_hashes) values
  ('<name>', 'owner', array[decode('<sha256 of their key, in hex>', 'hex')]),
  ('<name>', 'desk', array[decode('<sha256 of its key, in hex>', 'hex')]);
```

| Status | Means | Next |
| --- | --- | --- |
| `new` | To do | The desk answers |
| `question`, `testing` | Waiting for the sender | They answer, or say Looks good or Not yet |
| `good` | Waiting to go live | The desk says `live` after a release |
| `live`, `closed` | Done | Its picture is deleted after 30 days |

## The picture

It is drawn on the device from the page itself ([snapDOM](https://github.com/zumerlab/snapdom)), at most 2 million dots. Emails are blanked out in the copy it is drawn from. If it doesn't work, the words can still be sent. The code is in `apps/sudoku/src/ultimate/sendFeedback`.
