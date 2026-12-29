# 🚀 Better Naukri

> A lightweight, open-source Chrome extension that eliminates spam, consultancy reposts, and irrelevant listings on **Naukri.com**.

[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](https://www.gnu.org/licenses/gpl-3.0)
[![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-blue.svg)](https://developer.chrome.com/docs/extensions/mv3/intro/)

[🚀 Install from Chrome Web Store](https://chromewebstore.google.com/detail/better-naukri-job-spam-fi/jjccoeididefmdaimbkaampngcpdhdai) · [🧪 Try Interactive Demo](https://mrvishal2k2.me/projects/better-naukri)

Better Naukri — a free, open-source Chrome extension that filters Naukri spam and exposes detailed job insights. You can test the interactive extension simulator directly on the [product page](https://mrvishal2k2.me/projects/better-naukri) before installing.

<p align="center">
  <img src="assets/demo.gif" alt="Better Naukri in action on Naukri job listings" width="100%">
</p>

---

## 💡 The Problem

Anyone searching for jobs on Naukri.com in India knows the frustration:
* **Duplicate & High-Volume Spam:** High-volume consultancies, third-party staffing agencies, and mass-recruiters often flood search results by reposting identical listings dozens of times across multiple locations.
* **No Company Blocking:** Naukri provides **no built-in way** to block or exclude specific companies.
* **Irrelevant Roles:** Searching for *Frontend Developer* frequently shows *PHP*, *QA Automation*, *Wordpress*, *Technical Support*, or *Intern* positions.
* **Location Mismatch:** Blacklisting 50 different cities is exhausting when you only want to see jobs in *Bangalore* or *Remote*.

**Better Naukri** solves all of that with a clean, 1-click interface directly inside Naukri.

---

## ✨ Features

### 1. 🏢 Company Blocklist
* Block any company with **1-click** using the "Block" button injected next to company names on Naukri search cards.
* Manage your blocklist anytime via the extension popup.
* Blocking matches the full company name, ignoring case and extra spaces. Blocking *Target* keeps *On Target Solutions* visible.

### 2. 📍 Cities
* **Hide:** With Only show empty, a job that mentions a hidden city is hidden, even if it lists another city. Bangalore also matches Bengaluru. Remote also matches work from home. Delhi / NCR counts as one region.
* **Only show:** Optional. You only see jobs in these cities. A job listed as Bengaluru, Mysore, Hyderabad still shows when Bengaluru is here, even if Hyderabad is in Hide. Leave it empty to see every city except the ones you hid.

### 3. 💼 Titles
* **Hide:** Jobs with these words in the title are hidden. Java does not hide JavaScript. Intern still hides Java Intern.
* **Only show:** Optional. Add a word and you will only see titles that include it. A word in Hide is still removed. Leave it empty to see every title except the words you hid.
* On a Naukri card, **Hide word** removes a word. **Only show** limits the list to titles with that word.

### 4. 📊 Floating Dashboard Widget
* A compact floating dashboard in the bottom-right of Naukri search pages shows how many jobs have been filtered on the current page.
* Expand to see a live breakdown of filtered companies, locations, and titles.
* **Granular Eye Toggles `[👁️]`:** Click the eye icon next to any filtered group (company, location, title, or stale age) to temporarily unhide/re-hide those cards for your session without deleting stored rules.
* Includes a **Show Blocked** toggle (to inspect hidden jobs with visual reason badges) and a **Pause** filter toggle.

<table>
  <tr>
    <td width="70%" align="center" valign="middle">
      <img src="assets/show-blocked.png" alt="Naukri search with Hide place choices, card buttons, and the filter widget" width="100%">
    </td>
    <td width="30%" align="center" valign="middle">
      <img src="assets/popup-active.png" alt="Better Naukri settings on Locations, Only show, with Bengaluru and Remote" width="100%">
    </td>
  </tr>
</table>

### 5. 👥 Exact Applicant Counter, Real Views & Job Insights
* **Unmasks Exact Applicants & Views:** Reveals the real applicant count (e.g. `11,932 applicants`) and unmasked view count instead of Naukri's capped `100+` or `500+` labels.
* **Precise Posting Date & Freshness:** Displays the exact timestamp (e.g. `21 Sep 2026, 5:05 PM (1 day ago)`) with color indicators for stale vs. fresh postings.
* **Employer Type & KYC Badges:** Injects real-time badges indicating whether the posting is from a `🏢 Direct Employer` or a consultancy/staffing agency, along with `✅ KYC Verified` status.
* Zero extra network requests — extracts data directly from responses Naukri's servers already sent to your browser.

<p align="center">
  <img src="assets/job-details-insights.png" alt="Job Details Insights & Unmasked Stats" width="100%">
</p>

### 6. 📅 Filter Stale Postings by Job Age
* **Auto-Hide Stale Jobs:** Automatically hide postings older than a specific number of days (default: 30 days, fully configurable).
* **Precise Timestamp Checks:** Uses exact server-side post timestamps intercepted from Naukri's search API responses, with DOM fallback.
* **Configurable in Settings:** Toggle on/off and adjust the day threshold from the Settings tab.

### 7. 💾 Backup, Restore & Settings Hub
* **JSON Export & Import:** Export your filters (blocked companies, cities, title words, and the age limit) into a JSON backup file.
* **Import:** Lists merge without duplicates, ignoring case and extra spaces. The first spelling is kept. A backup can also restore the paused or active state and the age settings. The age limit stays between 1 and 365 whole days.
* **Clear Lists Manager:** Easily reset individual lists or perform a complete reset from the Settings tab.

### 8. 🔒 100% Private & Local
* Zero analytics, zero trackers, zero external servers.
* All data is stored locally in your browser via `chrome.storage.local`.
* Read the [Privacy Policy](https://mrvishal2k2.me/projects/better-naukri/privacy-policy) ([`PRIVACY.md`](PRIVACY.md)) and [Terms of Use](https://mrvishal2k2.me/projects/better-naukri/terms).

---

## 🚀 How to Install (Takes 30 Seconds)

### Install from the Chrome Web Store
[Add Better Naukri to Chrome](https://chromewebstore.google.com/detail/better-naukri-job-spam-fi/jjccoeididefmdaimbkaampngcpdhdai)

### Option 1: Clone via Git (Recommended — Easy Updates)
Cloning via Git makes getting future updates seamless — just run `git pull` whenever a new version is released!

1. Clone the repository:
   ```bash
   git clone https://github.com/mrvishal2k2/better-naukri.git
   ```
2. Open Chrome and navigate to `chrome://extensions`
3. Enable **Developer mode** (toggle in the top-right corner).
4. Click **Load unpacked** (button in top-left) and select the cloned `better-naukri` folder.

> 💡 **To update in the future:** Run `git pull` inside the folder and click the 🔄 reload icon on the Better Naukri card in `chrome://extensions`.

### Option 2: Download ZIP (No Git Required)
1. 📥 **[Download Latest Release (ZIP)](https://github.com/mrvishal2k2/better-naukri/releases/latest)** and extract it to a folder.
2. Open `chrome://extensions` ➔ enable **Developer mode** ➔ click **Load unpacked** and select the extracted folder.

That's it! Open [Naukri.com](https://www.naukri.com) and enjoy clean, spam-free search results.

---

## 💡 Why I Built This

Built with AI assistance to solve a real frustration I faced while searching for jobs on Naukri.

I've been using Better Naukri in my own job search and open-sourced it so other job seekers can benefit from it too.

---

## 🛠️ Tech Stack
* **Manifest V3** compliant Chrome Extension
* Pure JavaScript & CSS (zero heavy dependencies or frameworks)
* Native `MutationObserver` for real-time DOM filtering on infinite scroll and pagination

---

## Local tests

Run these commands from the repository root with Node.js 22 and npm.

```sh
npm --prefix tests ci
npm --prefix tests test
```

The tests run the extension scripts against sample pages with simulated Chrome storage. They use jsdom only for testing and never contact Naukri.

## 🤝 Contributing
Contributions, bug reports, and feature suggestions are welcome! Feel free to open an issue or submit a pull request.

---

## 📄 License
This project is licensed under the [GNU General Public License v3.0](LICENSE).
