import { Injectable, inject } from '@angular/core';
import {
  Firestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  query,
  where,
  orderBy,
  onSnapshot,
  Timestamp,
  increment,
  arrayUnion,
  writeBatch
} from '@angular/fire/firestore';
import {
  Storage,
  ref,
  uploadBytesResumable,
  getDownloadURL
} from '@angular/fire/storage';
import { Observable } from 'rxjs';
import { AppUser } from './auth.service';

export interface ChatContact {
  uid: string;
  fullName: string;
  role: 'doctor' | 'patient';
  specialty?: string;
  image?: string;
  phone?: string;
  hasAppointment?: boolean;
}

export interface ChatRoom {
  id: string; // Always `${doctorId}__${patientId}`
  doctorId: string;
  doctorName: string;
  doctorSpecialty?: string;
  doctorImage?: string;
  doctorPhone?: string;
  patientId: string;
  patientName: string;
  patientImage?: string;
  patientPhone?: string;
  participants: string[];
  lastMessage: string;
  lastMessageType: 'text' | 'image' | 'file';
  lastMessageSenderId: string;
  lastMessageAt: any;
  unreadCounts: Record<string, number>;
  typing: Record<string, boolean>;
  createdAt: any;
  updatedAt: any;
}

export interface ChatMessageReply {
  messageId: string;
  senderId: string;
  senderName: string;
  text: string;
  type: 'text' | 'image' | 'file';
}

export interface ChatAttachment {
  name: string;
  url: string;
  mimeType: string;
  size: number;
}

export interface ChatMessage {
  id?: string;
  roomId: string;
  senderId: string;
  senderRole: 'doctor' | 'patient';
  senderName: string;
  type: 'text' | 'image' | 'file';
  text: string;
  file?: ChatAttachment;
  replyTo?: ChatMessageReply;
  reactions?: Record<string, string>;
  readBy: string[];
  deletedForEveryone?: boolean;
  deletedAt?: any;
  createdAt: any;
}

const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024; // 15 MB

@Injectable({
  providedIn: 'root'
})
export class ChatService {
  private firestore = inject(Firestore);
  private storage = inject(Storage);
  private chatsCollection = collection(this.firestore, 'chats');

  /** Strictly enforces Doctor <-> Patient only (blocks P<->P and D<->D). */
  canChat(myRole?: string, otherRole?: string): boolean {
    return (
      (myRole === 'doctor' && otherRole === 'patient') ||
      (myRole === 'patient' && otherRole === 'doctor')
    );
  }

  /** Canonical room ID: always `${doctorId}__${patientId}`. */
  buildRoomId(userA: { uid: string; role: string }, userB: { uid: string; role: string }): string {
    if (!this.canChat(userA.role, userB.role)) {
      throw new Error('Chat is only allowed between doctors and patients.');
    }
    const doctorId = userA.role === 'doctor' ? userA.uid : userB.uid;
    const patientId = userA.role === 'patient' ? userA.uid : userB.uid;
    return `${doctorId}__${patientId}`;
  }

  /** Returns eligible opposite-role contacts only (Doctor gets Patients; Patient gets Doctors). */
  async getEligibleContacts(me: AppUser): Promise<ChatContact[]> {
    if (me.role !== 'doctor' && me.role !== 'patient') return [];

    const targetRole: 'doctor' | 'patient' = me.role === 'patient' ? 'doctor' : 'patient';

    // Track users who already have appointments with me so we sort them first
    const bookedIds = new Set<string>();
    try {
      const aptField = me.role === 'patient' ? 'patientId' : 'doctorId';
      const otherField = me.role === 'patient' ? 'doctorId' : 'patientId';
      const aptQuery = query(collection(this.firestore, 'appointments'), where(aptField, '==', me.uid));
      const aptSnap = await getDocs(aptQuery);
      aptSnap.forEach(d => {
        const otherId = d.data()?.[otherField];
        if (otherId) bookedIds.add(otherId);
      });
    } catch (e) {
      console.warn('Could not load appointment priority list for chat:', e);
    }

    const usersQuery = query(collection(this.firestore, 'users'), where('role', '==', targetRole));
    const snap = await getDocs(usersQuery);

    const contacts: ChatContact[] = [];
    snap.forEach(d => {
      const data = d.data() as any;
      if (d.id === me.uid) return;
      if (data.role !== targetRole) return;
      if (targetRole === 'doctor' && data.active === false) return;

      contacts.push({
        uid: d.id,
        fullName: data.fullName || (targetRole === 'doctor' ? 'Doctor' : 'Patient'),
        role: targetRole,
        specialty: data.specialization || data.specialty || '',
        image: data.image || '',
        phone: data.phone || '',
        hasAppointment: bookedIds.has(d.id)
      });
    });

    return contacts.sort((a, b) => {
      if (a.hasAppointment !== b.hasAppointment) return a.hasAppointment ? -1 : 1;
      return a.fullName.localeCompare(b.fullName);
    });
  }

  /** Real-time list of chat rooms for the current user (sorted client-side, no composite index required). */
  listenUserRooms(uid: string): Observable<ChatRoom[]> {
    const q = query(this.chatsCollection, where('participants', 'array-contains', uid));
    return new Observable<ChatRoom[]>(subscriber => {
      return onSnapshot(
        q,
        snapshot => {
          const rooms = snapshot.docs
            .map(d => ({ id: d.id, ...(d.data() as any) } as ChatRoom))
            .filter(room => room.doctorId && room.patientId && room.doctorId !== room.patientId)
            .sort((a, b) => this.toMillis(b.lastMessageAt || b.updatedAt) - this.toMillis(a.lastMessageAt || a.updatedAt));
          subscriber.next(rooms);
        },
        err => subscriber.error(err)
      );
    });
  }

  /** Real-time stream of messages for a room. */
  listenMessages(roomId: string): Observable<ChatMessage[]> {
    const messagesRef = collection(this.firestore, 'chats', roomId, 'messages');
    const q = query(messagesRef, orderBy('createdAt', 'asc'));
    return new Observable<ChatMessage[]>(subscriber => {
      return onSnapshot(
        q,
        snapshot => {
          const messages = snapshot.docs.map(d => ({ id: d.id, ...(d.data() as any) } as ChatMessage));
          subscriber.next(messages);
        },
        err => subscriber.error(err)
      );
    });
  }

  /** Opens an existing room or creates a new canonical Doctor <-> Patient room. */
  async getOrCreateRoom(me: AppUser, contact: ChatContact): Promise<ChatRoom> {
    if (!this.canChat(me.role, contact.role)) {
      throw new Error('Only Doctor ↔ Patient conversations are permitted.');
    }

    const roomId = this.buildRoomId(me, contact);
    const roomRef = doc(this.firestore, 'chats', roomId);
    const snap = await getDoc(roomRef);

    if (snap.exists()) {
      return { id: snap.id, ...(snap.data() as any) } as ChatRoom;
    }

    const isMeDoctor = me.role === 'doctor';
    const now = Timestamp.now();

    const newRoom: ChatRoom = {
      id: roomId,
      doctorId: isMeDoctor ? me.uid : contact.uid,
      doctorName: isMeDoctor ? me.fullName : contact.fullName,
      doctorSpecialty: isMeDoctor ? ((me as any).specialization || '') : (contact.specialty || ''),
      doctorImage: isMeDoctor ? (me.image || '') : (contact.image || ''),
      doctorPhone: isMeDoctor ? (me.phone || '') : (contact.phone || ''),
      patientId: isMeDoctor ? contact.uid : me.uid,
      patientName: isMeDoctor ? contact.fullName : me.fullName,
      patientImage: isMeDoctor ? (contact.image || '') : (me.image || ''),
      patientPhone: isMeDoctor ? (contact.phone || '') : (me.phone || ''),
      participants: [isMeDoctor ? me.uid : contact.uid, isMeDoctor ? contact.uid : me.uid],
      lastMessage: '',
      lastMessageType: 'text',
      lastMessageSenderId: '',
      lastMessageAt: now,
      unreadCounts: {
        [me.uid]: 0,
        [contact.uid]: 0
      },
      typing: {
        [me.uid]: false,
        [contact.uid]: false
      },
      createdAt: now,
      updatedAt: now
    };

    await setDoc(roomRef, newRoom);
    return newRoom;
  }

  /** Uploads an image or file attachment to Firebase Storage (max 15 MB). */
  uploadAttachment(
    roomId: string,
    file: File,
    onProgress?: (percent: number) => void
  ): Promise<ChatAttachment> {
    if (file.size > MAX_ATTACHMENT_BYTES) {
      return Promise.reject(new Error('File size must be under 15 MB.'));
    }

    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `chat-attachments/${roomId}/${Date.now()}_${safeName}`;
    const storageRef = ref(this.storage, storagePath);

    return new Promise((resolve, reject) => {
      const task = uploadBytesResumable(storageRef, file, {
        contentType: file.type || 'application/octet-stream'
      });

      task.on(
        'state_changed',
        snapshot => {
          if (onProgress && snapshot.totalBytes > 0) {
            onProgress(Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100));
          }
        },
        error => reject(error),
        async () => {
          try {
            const url = await getDownloadURL(task.snapshot.ref);
            resolve({
              name: file.name,
              url,
              mimeType: file.type || 'application/octet-stream',
              size: file.size
            });
          } catch (err) {
            reject(err);
          }
        }
      );
    });
  }

  /** Sends a text, image, or file message (with optional reply-to quote). */
  async sendMessage(params: {
    room: ChatRoom;
    sender: AppUser;
    text: string;
    attachment?: ChatAttachment;
    replyTo?: ChatMessageReply;
  }): Promise<void> {
    const { room, sender, text, attachment, replyTo } = params;
    if (sender.role !== 'doctor' && sender.role !== 'patient') {
      throw new Error('Only doctors and patients can send messages.');
    }

    const trimmed = (text || '').trim();
    if (!trimmed && !attachment) return;

    const recipientId = sender.uid === room.doctorId ? room.patientId : room.doctorId;
    const type: 'text' | 'image' | 'file' = attachment
      ? (attachment.mimeType.startsWith('image/') ? 'image' : 'file')
      : 'text';

    const now = Timestamp.now();
    const messagePayload: ChatMessage = {
      roomId: room.id,
      senderId: sender.uid,
      senderRole: sender.role,
      senderName: sender.fullName || (sender.role === 'doctor' ? 'Doctor' : 'Patient'),
      type,
      text: trimmed,
      readBy: [sender.uid],
      reactions: {},
      deletedForEveryone: false,
      createdAt: now
    };

    if (attachment) messagePayload.file = attachment;
    if (replyTo) messagePayload.replyTo = replyTo;

    const messagesRef = collection(this.firestore, 'chats', room.id, 'messages');
    await addDoc(messagesRef, messagePayload);

    const previewText =
      trimmed || (type === 'image' ? 'Photo' : attachment?.name || 'Attachment');

    const roomRef = doc(this.firestore, 'chats', room.id);
    await updateDoc(roomRef, {
      lastMessage: previewText,
      lastMessageType: type,
      lastMessageSenderId: sender.uid,
      lastMessageAt: now,
      updatedAt: now,
      [`unreadCounts.${recipientId}`]: increment(1),
      [`typing.${sender.uid}`]: false
    });
  }

  /** Resets my unread counter and adds my UID to readBy on unread messages. */
  async markRoomAsRead(roomId: string, myUid: string, messages: ChatMessage[]): Promise<void> {
    try {
      const roomRef = doc(this.firestore, 'chats', roomId);
      await updateDoc(roomRef, {
        [`unreadCounts.${myUid}`]: 0
      });

      const unread = messages.filter(
        m => m.id && m.senderId !== myUid && !(m.readBy || []).includes(myUid)
      );
      if (unread.length === 0) return;

      const batch = writeBatch(this.firestore);
      for (const msg of unread.slice(-50)) {
        const msgRef = doc(this.firestore, 'chats', roomId, 'messages', msg.id!);
        batch.update(msgRef, {
          readBy: arrayUnion(myUid)
        });
      }
      await batch.commit();
    } catch (e) {
      console.warn('Could not mark room as read:', e);
    }
  }

  /** Updates live typing indicator state. */
  async setTyping(roomId: string, myUid: string, isTyping: boolean): Promise<void> {
    try {
      const roomRef = doc(this.firestore, 'chats', roomId);
      await updateDoc(roomRef, {
        [`typing.${myUid}`]: isTyping
      });
    } catch {
      // Ignore transient typing update errors
    }
  }

  /** Adds, replaces, or removes a user's emoji reaction on a message. */
  async toggleReaction(roomId: string, message: ChatMessage, myUid: string, emoji: string): Promise<void> {
    if (!message.id) return;
    const msgRef = doc(this.firestore, 'chats', roomId, 'messages', message.id);
    const currentEmoji = message.reactions?.[myUid];
    const nextReactions = { ...(message.reactions || {}) };
    if (currentEmoji === emoji) {
      delete nextReactions[myUid];
    } else {
      nextReactions[myUid] = emoji;
    }
    await updateDoc(msgRef, { reactions: nextReactions });
  }

  /** Soft-deletes a sender's own message for everyone (WhatsApp-style). */
  async deleteMessageForEveryone(room: ChatRoom, message: ChatMessage, myUid: string): Promise<void> {
    if (!message.id || message.senderId !== myUid) return;
    const msgRef = doc(this.firestore, 'chats', room.id, 'messages', message.id);
    await updateDoc(msgRef, {
      deletedForEveryone: true,
      deletedAt: Timestamp.now(),
      text: '',
      file: null,
      reactions: {}
    });
  }

  toMillis(ts: any): number {
    if (!ts) return 0;
    if (typeof ts === 'number') return ts;
    if (typeof ts.toMillis === 'function') return ts.toMillis();
    if (typeof ts.toDate === 'function') return ts.toDate().getTime();
    const parsed = new Date(ts).getTime();
    return isNaN(parsed) ? 0 : parsed;
  }
}
