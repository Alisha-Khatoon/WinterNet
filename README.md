# 🧣 Blanket Run

A winter-relief network for one city, built on AWS for **WeMakeDevs × AWS Winter Hacks**.

1. **Supply runs:** donated blankets and jackets go to the shelters that are coldest and have waited longest, with handover codes so nothing goes missing.
2. **Bed finder and night rescue:** report someone sleeping out; volunteers hold a free bed for them and check for hypothermia signs.
3. **Cold-night command:** an hourly forecast check and a 6 pm alert in English and Hindi, with a voice version.
4. **WhatsApp intake and public ledger:** shelters paste requests as they get them; anyone can see what was really delivered.

AWS: Amplify Gen 2, Cognito, AppSync, DynamoDB, Lambda, EventBridge, SNS, Polly, Bedrock.

- How it works and why: [implementation.md](./implementation.md)
- Not an emergency service. In an emergency, call 112.

```bash
npm install
npx ampx sandbox      # your personal backend
npm run dev           # http://localhost:5173
npm test
```
