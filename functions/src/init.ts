import { initializeApp } from 'firebase-admin/app';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';

initializeApp();

export const db = getFirestore();
export const fieldValue = FieldValue;
export { Timestamp };
