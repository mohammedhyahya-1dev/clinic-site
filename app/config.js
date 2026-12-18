// Firebase web config (public by design; data is protected by login + Firestore rules)
export const firebaseConfig = {
  apiKey: "AIzaSyAQzHXmXnUFJT2-wfz7WSqN3dOprWe4C1g",
  authDomain: "yahya-dental-clinic.firebaseapp.com",
  projectId: "yahya-dental-clinic",
  storageBucket: "yahya-dental-clinic.firebasestorage.app",
  messagingSenderId: "647649466276",
  appId: "1:647649466276:web:03057a8c6c007ac9bd5331"
};
// Usernames are turned into emails: doctor -> doctor@yahya-clinic.app
export const EMAIL_DOMAIN = "yahya-clinic.app";
// Huda (the WhatsApp/Instagram assistant) runs here. The Chats page reads and sends through it;
// it only answers a signed-in clinic account.
export const HUDA_API = "https://huda-bot.p-mohammed-h-yahya.workers.dev";
