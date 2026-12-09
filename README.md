# ಶ್ರೀಶಂಕರಾನಂದಾಮೃತಮ್ – ಉತ್ಸವದ ಫೋಟೋಗಳು / Festival photos

Photos here appear in the app's **ಶ್ರೀ ಮಠದ ಉತ್ಸವಗಳು** (Math Festivals) section, with no app update.

## ಹೊಸ ಫೋಟೋ ಸೇರಿಸುವುದು / How to add photos

1. Open the festival's folder inside **photos**:
   - `aradhana` – ಶ್ರೀ ಸದ್ಗುರು ಶಂಕರಾನಂದ ಸ್ವಾಮಿಗಳ ಆರಾಧನಾ ಮಹೋತ್ಸವ
   - `guru-purnima` – ಶ್ರೀ ಗುರು ಪೂರ್ಣಿಮೆ
   - `shravana-saptaha` – ಶ್ರಾವಣ ಸಪ್ತಾಹ
   - `raghu-maharaja` – ಶ್ರೀ ರಘು ಮಹಾರಾಜರ ಪುಣ್ಯತಿಥಿ
2. Tap **Add file → Upload files**, choose the photos, then **Commit changes**.
3. Wait about 5 minutes. The photos are resized automatically (never cropped), added to
   the app, and one "New photos" notification is sent.

To remove a photo: open it in its folder, tap **⋯ → Delete file**, then **Commit changes**.

Do not edit `thumbs/` or `index.json` – the helper keeps them up to date.

## ಪ್ರಕಟಣೆಗಳು / Announcements

Easiest: the **admin dashboard** (see below). The same four forms are under **Actions**:

| Form | What it does |
|---|---|
| **Announcement: Send** | Title, message (`//` = new paragraph), event date (optional), Show for (days, optional, 1–365), photo (optional). The run summary shows the new **ID** (like `20261209-133000`). |
| **Announcement: List** | Table of live, ended and archived announcements with their IDs. |
| **Announcement: Edit** | The ID plus only what should change (blank keeps the old value); "Clear event date" / "Clear photo". The app shows "Edited · date, time". No new notification. |
| **Announcement: Remove** | By ID. The file moves to `announcements/archive/` (nothing is erased) and it leaves the app within seconds. |

- Each announcement is one file: `announcements/items/<ID>.json`.
- Photo: first upload it into the **announcements** folder (Add file → Upload files), then type its exact file name.
- Everything is checked first (title, lengths, date, days, photo). On any problem the form turns red with the
  reason, and nothing reaches devotees.
- An announcement with an event date (and every festival) reminds devotees at 8 am, a week before and a day before.
- **Where: test** sends only to the test copy of the app (`Shankaranandamrutam-Test`), never to devotees.

## ನುಡಿಮುತ್ತು ವೀಡಿಯೊಗಳು / Nudimuttu videos

YouTube links for each Nudimuttu, by its number (1–103), at most 10 each, in `nudimuttu/videos.json`.
Forms: **Nudimuttu: Add link / Edit link / Reorder links / Remove link / Bulk paste**.
Any YouTube link form works; other sites are refused; each video must be public. Bulk paste: lines like
`29, https://youtu.be/…` (separate them with `;` in the GitHub form); one bad line and nothing is saved.
Every Monday, **Nudimuttu: Check videos** takes out videos that are no longer public.
