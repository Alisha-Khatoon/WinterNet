<div align="center">

<img src="public/favicon.svg" width="72" alt="" />

# WinterNet

**Warm things. Warm beds. Tonight.**

One network for donors, volunteers and night shelters on cold nights.<br/>
Built on AWS for **WeMakeDevs × AWS Winter Hacks**.

<a href="https://main.d359k9djbh5noe.amplifyapp.com/"><img src="https://img.shields.io/badge/Open_the_live_app-1b8354?style=for-the-badge" alt="Open the live app" /></a>

**https://main.d359k9djbh5noe.amplifyapp.com**

<img src="https://skillicons.dev/icons?i=aws,react,ts,vite,graphql,dynamodb,nodejs,vitest" alt="AWS, React, TypeScript, Vite, GraphQL, DynamoDB, Node.js, Vitest" />

<br/><br/>

<img src="docs/screenshots/home-laptop.png" width="880" alt="Front page: tonight's temperature, buttons to listen to the alert, and four roles to try" />

</div>

## Why

On a cold night one place has spare blankets, another has none, and someone is sleeping outside near an empty bed. WinterNet connects them.

## Try it

Open the [live app](https://main.d359k9djbh5noe.amplifyapp.com/) and press a role under **Try a demo**. No sign-up needed. **Volunteer** and **Coordinator** show the most straight away.

| Role | What they do |
|---|---|
| 🚚 **Volunteer** | Takes donated items to a shelter. On night duty, brings people in from the cold. |
| 🏠 **Shelter** | Says what it needs and how many beds are free. |
| 📦 **Collection point** | Counts donated items and hands them to volunteers. |
| 🛡️ **Coordinator** | Checks new shelters and watches the whole night. |

Anyone signed in can ask for help for a person sleeping outside.

## Features

### 💬 A shelter just sends a message

No forms. The shelter pastes or speaks a message in Hindi or English, and WinterNet turns it into a list to check and add.

The collection point sees who is coming, and the code to give them.

<table>
<tr>
<td align="center" width="33%"><img src="docs/screenshots/message-request.png" width="250" alt="A Hindi message turned into 40 blankets and 20 sweaters" /><br/><sub><b>Shelter:</b> a message becomes a list</sub></td>
<td align="center" width="33%"><img src="docs/screenshots/pickup-codes.png" width="250" alt="A collection point with its stock and a volunteer's pickup code" /><br/><sub><b>Collection point:</b> stock and who is coming</sub></td>
<td align="center" width="33%"><img src="docs/screenshots/volunteer-runs.png" width="250" alt="A delivery a volunteer can claim, with the map" /><br/><sub><b>Volunteer:</b> pick one to deliver</sub></td>
</tr>
</table>

### 🚚 Deliveries you can trust

- **Only one claim wins.** Two volunteers claim the same items at the same moment: one gets them, the other is told at once.
- **Every handover needs a code.** A 4-digit code at pickup and another at the shelter. Five wrong tries lock the run.
- **Plans can change on the way.** If a shelter needs less, the volunteer is told and can send the rest to another shelter.

<table>
<tr>
<td align="center" width="33%"><img src="docs/screenshots/one-claim-wins.png" width="250" alt="Two volunteers' screens: one claim succeeds, the other is told there is not enough" /><br/><sub>Two volunteers, one winner</sub></td>
<td align="center" width="33%"><img src="docs/screenshots/handover-code.png" width="250" alt="A volunteer typing a pickup code" /><br/><sub>The pickup code</sub></td>
<td align="center" width="33%"><img src="docs/screenshots/plan-changed.png" width="250" alt="A volunteer is offered another shelter for 20 extra blankets" /><br/><sub>20 blankets too many: send them on</sub></td>
</tr>
</table>

### 🌙 Night rescue

- Report a person sleeping outside, with a pin on the map. No names, no photos.
- Only volunteers **on duty** see the requests, and only one can take each.
- The volunteer **holds a bed for 30 minutes**. Unused beds are freed by themselves.
- A quick check for signs of dangerous cold. Any sign shows **Call 108 or 112 now**.

<table>
<tr>
<td align="center" width="33%"><img src="docs/screenshots/request-help.png" width="250" alt="The form to request a rescue" /><br/><sub>Ask for help</sub></td>
<td align="center" width="33%"><img src="docs/screenshots/night-rescue.png" width="250" alt="The night rescue page with the duty switch and map" /><br/><sub>Go on duty</sub></td>
<td align="center" width="33%"><img src="docs/screenshots/warning-signs.png" width="250" alt="Stopped shivering is ticked, and the app says to call 108 or 112" /><br/><sub>Check for warning signs</sub></td>
</tr>
</table>

### ❄️ Cold alert you can hear

- Tonight's temperature for **any area** you type, or where you are.
- Press **Listen** to hear it in Hindi or English, with your area and its temperature.
- The forecast is checked **every hour** for every shelter. The colder a shelter's night, the higher it goes on the urgent list.
- On a cold night, an email goes out at **6 pm**.

<table>
<tr>
<td align="center" width="50%"><img src="docs/screenshots/cold-alert.png" width="330" alt="The cold alert in English with two listen buttons" /><br/><sub>English</sub></td>
<td align="center" width="50%"><img src="docs/screenshots/cold-alert-hindi.png" width="330" alt="The cold alert in Hindi with two listen buttons" /><br/><sub>Hindi</sub></td>
</tr>
</table>

### 🛡️ The whole night on one page

The coordinator sees what is needed, on the way and delivered, the free beds, and a live list that updates by itself.

<div align="center">
<img src="docs/screenshots/tonight-laptop.png" width="880" alt="The coordinator's page: totals, live activity and the map" />
</div>

It works the same on a phone:

<div align="center">
<img src="docs/screenshots/tonight.png" width="250" alt="The coordinator's page on a phone" />
</div>

## Tech stack

### AWS

| | Service | What it does here |
|:-:|---|---|
| <img src="https://icon.icepanel.io/AWS/svg/Front-End-Web-Mobile/Amplify.svg" width="36" alt="" /> | **Amplify Gen 2** | Hosts the app. The whole backend is TypeScript code. |
| <img src="https://icon.icepanel.io/AWS/svg/Security-Identity-Compliance/Cognito.svg" width="36" alt="" /> | **Cognito** | Sign-in and the four roles |
| <img src="https://icon.icepanel.io/AWS/svg/App-Integration/AppSync.svg" width="36" alt="" /> | **AppSync** | GraphQL API, and live updates on every open screen |
| <img src="https://icon.icepanel.io/AWS/svg/Database/DynamoDB.svg" width="36" alt="" /> | **DynamoDB** | All data. Transactions make sure only one claim wins. |
| <img src="https://icon.icepanel.io/AWS/svg/Compute/Lambda.svg" width="36" alt="" /> | **Lambda** | All the rules, and two timed jobs |
| <img src="https://icon.icepanel.io/AWS/svg/App-Integration/EventBridge.svg" width="36" alt="" /> | **EventBridge** | Checks the forecast every hour, frees unused beds every 5 minutes |
| <img src="https://icon.icepanel.io/AWS/svg/App-Integration/Simple-Notification-Service.svg" width="36" alt="" /> | **SNS** | Email alerts to the right people |
| <img src="https://icon.icepanel.io/AWS/svg/Machine-Learning/Polly.svg" width="36" alt="" /> | **Polly** | Reads the cold alert aloud in Hindi and English |

Also in the code, ready to switch on: **Amazon Bedrock** (Nova Lite) to understand messages and **Amazon Transcribe** to turn speech into text. Until then our own Hindi and English reader and the browser's speech-to-text do the job.

### App

| | Tool | What it does here |
|:-:|---|---|
| <img src="https://skillicons.dev/icons?i=react" width="36" alt="" /> | **React 19** | The screens |
| <img src="https://skillicons.dev/icons?i=ts" width="36" alt="" /> | **TypeScript** | One language for the app and the backend |
| <img src="https://skillicons.dev/icons?i=vite" width="36" alt="" /> | **Vite** | Runs and builds the app |
| <img src="https://cdn.simpleicons.org/leaflet" width="36" alt="" /> | **Leaflet** | The map |
| <img src="https://cdn.simpleicons.org/openstreetmap" width="36" alt="" /> | **OpenStreetMap** and **Photon** | Map pictures and place search |
| 🌡️ | **Open-Meteo** | The weather forecast |
| <img src="https://skillicons.dev/icons?i=vitest" width="36" alt="" /> | **Vitest** | Tests |

### How it fits together

```mermaid
flowchart LR
  App["App<br/>React"] -->|sign in| Cognito
  App <-->|live data| AppSync
  AppSync --> Lambda
  AppSync -->|read| DynamoDB
  Lambda -->|safe writes| DynamoDB
  Lambda --> SNS["SNS<br/>email"]
  Lambda --> Polly["Polly<br/>voice"]
  EventBridge -->|on a timer| Lambda
  Lambda -->|hourly| Meteo["Open-Meteo<br/>forecast"]
```

## Run it yourself

You need Node 20.19 or newer and an AWS account.

```bash
npm install
npx ampx sandbox      # your own backend on AWS
npm run dev           # http://localhost:5173
npm test
```

How it works inside, and why: [implementation.md](./implementation.md)

## Team

| | Built |
|---|---|
| **Alisha** | Deliveries, sign-in and the shared core |
| **Sakshi** | Bed finder and night rescue |
| **Swati** | Cold alert: hourly forecast, coldest shelters first, the 6 pm email, Hindi and English text, the Hindi voice and the coal smoke warning. Also volunteer names at handover, and editing and closing collection points |
| **Prince** | Message request, public totals and the app shell |

---

<div align="center">

**WinterNet is not an emergency service. In danger, call 112. For an ambulance, call 108.**

</div>
