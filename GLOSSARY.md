# Storagi glossary

Storagi is one person's temporary shelf for moving files and short texts between devices. These are the words the code, the docs and the dashboard use for it. Decisions behind them are in [docs/adr](docs/adr/).

## The shelf

**Shelf**:
One running Storagi, holding the **Owner**'s **Inbox** and **Text**, reached through one bookmarked address. It is temporary transfer storage, never an archive.
_Avoid_: Drive, cloud, archive, server (for the whole thing)

**Item**:
One file or one text on the **Shelf**. Every item has a **Source** and an **Expiry**.
_Avoid_: Entry, object, record

**Inbox**:
The **Shelf**'s single list of completed files, newest first. A file with the same name as another stays a separate item.
_Avoid_: Files list, library, folder

**Text**:
The **Shelf**'s list of short texts (links and notes) sent from one device to copy or open on another; also one such text. The dashboard calls the list the Text shelf. Storagi never reads the clipboard by itself.
_Avoid_: Notes, clipboard, snippets, messages, paste

**Partial upload**:
A file whose upload has started but not finished. It is not in the **Inbox**, it holds a **Reservation**, and it can be resumed until it expires after 24 hours without new data.
_Avoid_: Incomplete file, pending upload, draft

**Transfer**:
One upload or download in progress in the dashboard, shown in the Transfers panel.
_Avoid_: Job, task

**Hover preview**:
A quick look at an image, video or text file, shown when resting the pointer on (or long-pressing) its name. Images and videos use a small copy the server re-encodes.
_Avoid_: Thumbnail

**Source**:
Who put an **Item** on the **Shelf**: the **Agent**'s name, or nobody for the **Owner**.
_Avoid_: Origin (that is the HTTPS address), uploader, author

## Lifetimes and space

**Retention policy**:
How many days an **Item** stays on the **Shelf**: one value for both **Inbox** and **Text**, 30 days by default, chosen from 1, 7, 14, 30, 60 or 90 in Settings. Files count from upload completion, texts from when they were sent.
_Avoid_: Expiry setting, TTL, lifetime setting

**Expiry**:
The moment an **Item** stops being available, set by the **Retention policy**. Saving a new policy moves the expiry of every live completed file and text (partial uploads keep their own 24-hour rule); an expired item never comes back.
_Avoid_: TTL

**Cleanup**:
The periodic job that physically removes expired **Items**, **Partial uploads**, sessions, pairings and tokens. Access stops at **Expiry** whether or not cleanup has run yet.
_Avoid_: Garbage collection, purge

**Budget**:
The 200 GiB of space the **Shelf** may use for files. When it is full, uploads are refused; nothing unexpired is deleted to make room. **Text** has its own limit of 100 items.
_Avoid_: Quota (for the total), disk limit

**Reservation**:
The space a **Partial upload** holds against the **Budget**: its whole declared size, taken when the upload starts.
_Avoid_: Hold, allocation

## Deleting

**Deferred delete**:
A delete the dashboard holds back until the **Grace** ends, or until the page closes, before asking the server to delete. Nothing is kept on the server once it is sent.
_Avoid_: Soft delete, trash, recycle bin

**Grace**:
The four-second window after a delete in which Undo cancels it. A row shows Deleted, Undo and a countdown meanwhile.
_Avoid_: Undo timeout, delay

## Access

**Owner**:
The one person Storagi serves, identified by one Google account's permanent ID. Nobody else can sign in.
_Avoid_: User, admin, account holder

**Enrollment**:
The one-time owner setup that finds the **Owner**'s Google account ID so it can be written into the configuration. Signing in never makes someone the owner.
_Avoid_: Registration, sign-up

**Agent**:
An AI tool that uses the **Shelf** through the `storagi` command-line tool with a token the **Owner** approved. It can only do what its **Scopes** allow and can never delete or change settings.
_Avoid_: Bot, client, device, integration

**Pairing**:
The short-lived handshake that connects an **Agent**: the agent shows a code, and the **Owner** enters and approves it in Settings. The CLI's `login` command starts one.
_Avoid_: Agent login, enrollment, registration

**Scope**:
One permission an **Agent** holds: `files:read`, `files:write`, `text:read` or `text:write`.
_Avoid_: Permission, role, right

## Releases and project work

**Release**:
A build of an owner-created `v*` tag. The **Shelf** reports its version and serves the matching CLI.
_Avoid_: Deploy (for the build itself)

**Stage record**:
The file in `docs/stages/` where one agent or review round records what it did, checked and left open.
_Avoid_: Log, changelog
