# Moving off Monday

Source: monday.com account `bravomedia-cast`, workspace "Bravo Media", folder Project Management.
Read on 2026-12-17.

## What's there

- **High-Level / Master Projects - Experiential** (board 18398839665): one item per job.
  - Columns: Project, Description (running notes, often pasted morning-scan updates), Lead (person), Status, Timeline (date range), Due Date. Items also carry Updates and a few Subitems.
  - Groups: **New Projects** (9), **Active Projects** (17), **Completed Projects** (2).
- **Low-Level / Projects - Experiential**: one board per job (for example "Madrigal - Display", "Level 99 - Projection..."), holding that job's tasks.
- BD Pipeline and BD Operating Board: **not imported** (biz dev stays in HubSpot and Bravo HQ).

## Import rules

| Monday | Bravo Projects |
| --- | --- |
| Item in **Active Projects** | Project, status In production (producer reviews status after import) |
| Item in **Completed Projects** | Project, status Complete |
| Item in **New Projects** | **Not imported unless booked.** Most are pitches or proposals (for example Philadelphia Union $17.5K proposal, Medscape $48K preliminary numbers), which belong in HubSpot. David or the producer marks which ones are booked. |
| Project name "Client — Job" | Client + project name, split on the dash |
| Description | Summary (latest paragraph), full text kept in the first comment |
| Lead | Producer |
| Timeline | Start date / show end (producer confirms load-in and show dates) |
| Due Date | Show start, when there is no better date |
| Updates | Comments, with original author and date in the text |
| Subitems, and items on the job's Low-Level board | Tasks |
| HubSpot deal id found in the description | hubspot_deal_id |

Many descriptions are months old (last notes in May 2026), so each active project gets a 5-minute check by its producer after import rather than a blind copy.

## How the export happens

The Claude monday connector is signed into a different, empty account (`bravomedia-gang`). Either reconnect it to `bravomedia-cast`, or an admin runs **Administration → Account → Export account data** and drops the zip in the project files. The import script reads either.
