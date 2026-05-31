import { initializeApp, getApps } from "firebase/app";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyDSDystuKT28pKcYXwlstEXpahrIg-YId8",
  authDomain: "sushinoteenrolles.firebaseapp.com",
  projectId: "sushinoteenrolles",
  storageBucket: "sushinoteenrolles.firebasestorage.app",
  messagingSenderId: "17278208093",
  appId: "1:17278208093:web:fe81e8b26957ba55c665b4",
};

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];

export const db = getFirestore(app);
