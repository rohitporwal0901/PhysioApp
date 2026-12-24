import {
  Component,
  DestroyRef,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
  inject
} from '@angular/core';
import { CommonModule, Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';
import { LucideAngularModule } from 'lucide-angular';
import { AuthService, AppUser } from '../../../core/services/auth.service';
import { ToastService } from '../../../core/services/toast.service';
import {
  ChatAttachment,
  ChatContact,
  ChatMessage,
  ChatMessageReply,
  ChatRoom,
  ChatService
} from '../../../core/services/chat.service';

@Component({
  selector: 'app-chat',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  templateUrl: './chat.component.html',
  styleUrl: './chat.component.scss'
})
export class ChatComponent implements OnInit, OnDestroy {
  private chatService = inject(ChatService);
  private authService = inject(AuthService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private location = inject(Location);
  private toast = inject(ToastService);
  private destroyRef = inject(DestroyRef);

  @ViewChild('messagesContainer') messagesContainer?: ElementRef<HTMLDivElement>;
  @ViewChild('messageInput') messageInput?: ElementRef<HTMLTextAreaElement>;
  @ViewChild('fileInput') fileInput?: ElementRef<HTMLInputElement>;

  currentUser: AppUser | null = null;
  rooms: ChatRoom[] = [];
  contacts: ChatContact[] = [];
  messages: ChatMessage[] = [];

  selectedRoom: ChatRoom | null = null;
  activeListTab: 'chats' | 'contacts' = 'chats';
  searchQuery = '';
  messageText = '';

  isLoadingRooms = true;
  isLoadingContacts = false;
  isLoadingMessages = false;
  isSending = false;
  uploadProgress = 0;

  replyingTo: ChatMessage | null = null;
  selectedFile: File | null = null;
  selectedFilePreviewUrl: string | null = null;

  activeMenuMessageId: string | null = null;
  highlightedMessageId: string | null = null;
  showEmojiPicker = false;
  lightboxImage: { url: string; name: string } | null = null;

  readonly quickReactions = ['👍', '❤️', '😊', '🙏', '👏'];
  readonly emojiPalette = [
    '😊', '😀', '🙏', '👍', '❤️', '👏', '🤝', '💪',
    '🩺', '💊', '🏥', '✅', '⏰', '📅', '📞', '📝',
    '😢', '🤒', '🤕', '😌', '🎉', '✨', '👌', '💯'
  ];

  private messagesSub?: Subscription;
  private typingTimeout: any = null;
  private isCurrentlyTyping = false;
  private pendingOpenUserId: string | null = null;

  ngOnInit(): void {
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(params => {
        const targetUid = params.get('userId');
        if (targetUid) {
          this.pendingOpenUserId = targetUid;
          this.tryOpenPendingUser();
        }
      });

    this.authService.currentUser$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(user => {
        if (!user) return;
        this.currentUser = user;

        if (user.role !== 'doctor' && user.role !== 'patient') {
          this.isLoadingRooms = false;
          return;
        }

        this.loadRooms(user.uid);
        this.loadContacts(user);
      });
  }

  ngOnDestroy(): void {
    this.clearTypingState();
    this.messagesSub?.unsubscribe();
    this.revokeFilePreview();
  }

  get isDoctor(): boolean {
    return this.currentUser?.role === 'doctor';
  }

  get partnerRoleLabel(): string {
    return this.isDoctor ? 'Patients' : 'Doctors';
  }

  get filteredRooms(): ChatRoom[] {
    const q = this.searchQuery.trim().toLowerCase();
    if (!q) return this.rooms;
    return this.rooms.filter(room => {
      const name = this.getPartnerName(room).toLowerCase();
      const spec = (room.doctorSpecialty || '').toLowerCase();
      const last = (room.lastMessage || '').toLowerCase();
      return name.includes(q) || spec.includes(q) || last.includes(q);
    });
  }

  get filteredContacts(): ChatContact[] {
    const q = this.searchQuery.trim().toLowerCase();
    if (!q) return this.contacts;
    return this.contacts.filter(c => {
      const name = (c.fullName || '').toLowerCase();
      const spec = (c.specialty || '').toLowerCase();
      return name.includes(q) || spec.includes(q);
    });
  }

  get isPartnerTyping(): boolean {
    if (!this.selectedRoom || !this.currentUser) return false;
    const partnerId = this.getPartnerId(this.selectedRoom);
    return !!this.selectedRoom.typing?.[partnerId];
  }

  get totalUnread(): number {
    if (!this.currentUser) return 0;
    return this.rooms.reduce((sum, r) => sum + (r.unreadCounts?.[this.currentUser!.uid] || 0), 0);
  }

  get isDarkMode(): boolean {
    return document.documentElement.classList.contains('dark');
  }

  toggleDarkMode(): void {
    document.documentElement.classList.toggle('dark');
  }

  goBackFromChat(): void {
    if (window.history.length > 1) {
      this.location.back();
    } else {
      this.router.navigate([this.isDoctor ? '/doctor/dashboard' : '/patient/dashboard']);
    }
  }

  private loadRooms(uid: string): void {
    this.isLoadingRooms = true;
    this.chatService.listenUserRooms(uid)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: rooms => {
          this.rooms = rooms;
          this.isLoadingRooms = false;

          // Keep selectedRoom synced for typing indicator & unread state
          if (this.selectedRoom) {
            const updated = rooms.find(r => r.id === this.selectedRoom!.id);
            if (updated) this.selectedRoom = updated;
          }

          this.tryOpenPendingUser();
        },
        error: err => {
          console.error('Chat rooms listener error:', err);
          this.isLoadingRooms = false;
        }
      });
  }

  private async loadContacts(user: AppUser): Promise<void> {
    this.isLoadingContacts = true;
    try {
      this.contacts = await this.chatService.getEligibleContacts(user);
      this.tryOpenPendingUser();
    } catch (err) {
      console.error('Could not load chat contacts:', err);
    } finally {
      this.isLoadingContacts = false;
    }
  }

  private tryOpenPendingUser(): void {
    if (!this.pendingOpenUserId || !this.currentUser) return;
    const targetId = this.pendingOpenUserId;

    const existingRoom = this.rooms.find(
      r => r.doctorId === targetId || r.patientId === targetId
    );
    if (existingRoom) {
      this.pendingOpenUserId = null;
      this.selectRoom(existingRoom);
      return;
    }

    const contact = this.contacts.find(c => c.uid === targetId);
    if (contact) {
      this.pendingOpenUserId = null;
      this.startChatWithContact(contact);
    }
  }

  async startChatWithContact(contact: ChatContact): Promise<void> {
    if (!this.currentUser) return;
    if (!this.chatService.canChat(this.currentUser.role, contact.role)) {
      this.toast.error('Chat is only available between doctors and patients.', 'Not Allowed');
      return;
    }

    try {
      const room = await this.chatService.getOrCreateRoom(this.currentUser, contact);
      this.activeListTab = 'chats';
      this.selectRoom(room);
    } catch (err: any) {
      console.error('Failed to open chat room:', err);
      this.toast.error(err?.message || 'Unable to start conversation.', 'Chat Error');
    }
  }

  selectRoom(room: ChatRoom): void {
    if (this.selectedRoom?.id === room.id && this.messagesSub) {
      return;
    }

    this.clearTypingState();
    this.selectedRoom = room;
    this.messages = [];
    this.replyingTo = null;
    this.activeMenuMessageId = null;
    this.showEmojiPicker = false;
    this.clearSelectedFile();
    this.isLoadingMessages = true;

    this.messagesSub?.unsubscribe();
    this.messagesSub = this.chatService.listenMessages(room.id).subscribe({
      next: msgs => {
        const wasNearBottom = this.isNearBottom();
        this.messages = msgs;
        this.isLoadingMessages = false;

        if (this.currentUser) {
          const hasUnreadFromOther = msgs.some(
            m => m.senderId !== this.currentUser!.uid && !(m.readBy || []).includes(this.currentUser!.uid)
          );
          if (hasUnreadFromOther || (room.unreadCounts?.[this.currentUser.uid] || 0) > 0) {
            this.chatService.markRoomAsRead(room.id, this.currentUser.uid, msgs);
          }
        }

        if (wasNearBottom || msgs.length <= 20) {
          this.scrollToBottom();
        }
      },
      error: err => {
        console.error('Messages listener error:', err);
        this.isLoadingMessages = false;
      }
    });

    setTimeout(() => this.messageInput?.nativeElement?.focus(), 100);
  }

  closeActiveChat(): void {
    this.clearTypingState();
    this.selectedRoom = null;
    this.messagesSub?.unsubscribe();
    this.messages = [];
    this.replyingTo = null;
    this.activeMenuMessageId = null;
    this.showEmojiPicker = false;
    this.clearSelectedFile();
  }

  // ═══════════════════════════════════════
  //  SENDING, REPLY & ATTACHMENTS
  // ═══════════════════════════════════════

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    if (file.size > 15 * 1024 * 1024) {
      this.toast.error('Please select a file smaller than 15 MB.', 'File Too Large');
      input.value = '';
      return;
    }

    this.clearSelectedFile();
    this.selectedFile = file;

    if (file.type.startsWith('image/')) {
      this.selectedFilePreviewUrl = URL.createObjectURL(file);
    }

    input.value = '';
    setTimeout(() => this.messageInput?.nativeElement?.focus(), 50);
  }

  clearSelectedFile(): void {
    this.selectedFile = null;
    this.uploadProgress = 0;
    this.revokeFilePreview();
  }

  private revokeFilePreview(): void {
    if (this.selectedFilePreviewUrl) {
      URL.revokeObjectURL(this.selectedFilePreviewUrl);
      this.selectedFilePreviewUrl = null;
    }
  }

  triggerFilePicker(): void {
    this.fileInput?.nativeElement?.click();
  }

  startReply(message: ChatMessage): void {
    if (message.deletedForEveryone) return;
    this.replyingTo = message;
    this.activeMenuMessageId = null;
    setTimeout(() => this.messageInput?.nativeElement?.focus(), 50);
  }

  cancelReply(): void {
    this.replyingTo = null;
  }

  onMessageInput(): void {
    if (!this.selectedRoom || !this.currentUser) return;

    if (!this.isCurrentlyTyping && this.messageText.trim().length > 0) {
      this.isCurrentlyTyping = true;
      this.chatService.setTyping(this.selectedRoom.id, this.currentUser.uid, true);
    }

    clearTimeout(this.typingTimeout);
    this.typingTimeout = setTimeout(() => {
      this.clearTypingState();
    }, 2200);
  }

  private clearTypingState(): void {
    clearTimeout(this.typingTimeout);
    if (this.isCurrentlyTyping && this.selectedRoom && this.currentUser) {
      this.isCurrentlyTyping = false;
      this.chatService.setTyping(this.selectedRoom.id, this.currentUser.uid, false);
    }
  }

  onComposerKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      this.sendMessage();
    }
  }

  insertEmoji(emoji: string): void {
    this.messageText = (this.messageText || '') + emoji;
    this.onMessageInput();
    this.messageInput?.nativeElement?.focus();
  }

  async sendMessage(): Promise<void> {
    if (!this.selectedRoom || !this.currentUser || this.isSending) return;
    const text = this.messageText.trim();
    if (!text && !this.selectedFile) return;

    this.isSending = true;
    this.showEmojiPicker = false;
    this.activeMenuMessageId = null;
    this.clearTypingState();

    const room = this.selectedRoom;
    const sender = this.currentUser;
    const fileToUpload = this.selectedFile;
    const replyTarget = this.replyingTo;

    let replyPayload: ChatMessageReply | undefined;
    if (replyTarget?.id) {
      replyPayload = {
        messageId: replyTarget.id,
        senderId: replyTarget.senderId,
        senderName: replyTarget.senderName,
        text: replyTarget.text || (replyTarget.type === 'image' ? 'Photo' : replyTarget.file?.name || 'Attachment'),
        type: replyTarget.type
      };
    }

    try {
      let attachment: ChatAttachment | undefined;
      if (fileToUpload) {
        attachment = await this.chatService.uploadAttachment(room.id, fileToUpload, pct => {
          this.uploadProgress = pct;
        });
      }

      await this.chatService.sendMessage({
        room,
        sender,
        text,
        attachment,
        replyTo: replyPayload
      });

      this.messageText = '';
      this.replyingTo = null;
      this.clearSelectedFile();
      this.scrollToBottom();
    } catch (err: any) {
      console.error('Send message failed:', err);
      this.toast.error(err?.message || 'Could not send message. Please try again.', 'Send Failed');
    } finally {
      this.isSending = false;
      this.uploadProgress = 0;
    }
  }

  // ═══════════════════════════════════════
  //  MESSAGE ACTIONS
  // ═══════════════════════════════════════

  toggleMessageMenu(messageId?: string, event?: Event): void {
    if (event) event.stopPropagation();
    if (!messageId) return;
    this.activeMenuMessageId = this.activeMenuMessageId === messageId ? null : messageId;
  }

  closeMessageMenus(): void {
    this.activeMenuMessageId = null;
  }

  async reactToMessage(message: ChatMessage, emoji: string): Promise<void> {
    if (!this.selectedRoom || !this.currentUser || message.deletedForEveryone) return;
    this.activeMenuMessageId = null;
    try {
      await this.chatService.toggleReaction(this.selectedRoom.id, message, this.currentUser.uid, emoji);
    } catch (err) {
      console.error('Reaction failed:', err);
    }
  }

  async copyMessageText(message: ChatMessage): Promise<void> {
    this.activeMenuMessageId = null;
    if (!message.text) return;
    try {
      await navigator.clipboard.writeText(message.text);
      this.toast.success('Message copied', 'Copied');
    } catch {
      this.toast.error('Could not copy message', 'Error');
    }
  }

  async deleteMessage(message: ChatMessage): Promise<void> {
    if (!this.selectedRoom || !this.currentUser) return;
    this.activeMenuMessageId = null;
    try {
      await this.chatService.deleteMessageForEveryone(this.selectedRoom, message, this.currentUser.uid);
    } catch (err) {
      console.error('Delete message failed:', err);
      this.toast.error('Could not delete message.', 'Error');
    }
  }

  scrollToMessage(messageId: string): void {
    const el = document.getElementById('msg-' + messageId);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    this.highlightedMessageId = messageId;
    setTimeout(() => {
      if (this.highlightedMessageId === messageId) {
        this.highlightedMessageId = null;
      }
    }, 1500);
  }

  openLightbox(url: string, name: string): void {
    this.lightboxImage = { url, name };
  }

  closeLightbox(): void {
    this.lightboxImage = null;
  }

  // ═══════════════════════════════════════
  //  DISPLAY HELPERS
  // ═══════════════════════════════════════

  getPartnerId(room: ChatRoom): string {
    return this.currentUser?.uid === room.doctorId ? room.patientId : room.doctorId;
  }

  getPartnerName(room: ChatRoom): string {
    const raw = this.currentUser?.uid === room.doctorId ? room.patientName : room.doctorName;
    if (this.currentUser?.uid === room.patientId && raw) {
      return /^dr\.?\s/i.test(raw.trim()) ? raw.trim() : `Dr. ${raw.trim()}`;
    }
    return raw || (this.isDoctor ? 'Patient' : 'Doctor');
  }

  getPartnerSubtitle(room: ChatRoom): string {
    if (this.currentUser?.uid === room.patientId) {
      return room.doctorSpecialty || 'Verified Doctor';
    }
    return 'Patient';
  }

  getPartnerImage(room: ChatRoom): string {
    const img = this.currentUser?.uid === room.doctorId ? room.patientImage : room.doctorImage;
    if (img && !img.includes('ui-avatars.com')) return img;
    const label = encodeURIComponent(this.getPartnerName(room));
    return `https://ui-avatars.com/api/?name=${label}&background=0E93A5&color=fff&size=128`;
  }

  getPartnerPhone(room: ChatRoom): string {
    return (this.currentUser?.uid === room.doctorId ? room.patientPhone : room.doctorPhone) || '';
  }

  getContactImage(contact: ChatContact): string {
    if (contact.image && !contact.image.includes('ui-avatars.com')) return contact.image;
    const label = encodeURIComponent(contact.fullName || 'User');
    return `https://ui-avatars.com/api/?name=${label}&background=0E93A5&color=fff&size=128`;
  }

  formatContactName(contact: ChatContact): string {
    const name = (contact.fullName || '').trim();
    if (contact.role === 'doctor') {
      return /^dr\.?\s/i.test(name) ? name : `Dr. ${name}`;
    }
    return name || 'Patient';
  }

  getUnreadCount(room: ChatRoom): number {
    if (!this.currentUser) return 0;
    return room.unreadCounts?.[this.currentUser.uid] || 0;
  }

  isMyMessage(msg: ChatMessage): boolean {
    return msg.senderId === this.currentUser?.uid;
  }

  isMessageReadByOther(msg: ChatMessage): boolean {
    if (!this.selectedRoom || !this.currentUser) return false;
    const partnerId = this.getPartnerId(this.selectedRoom);
    return (msg.readBy || []).includes(partnerId);
  }

  getReactionList(msg: ChatMessage): Array<{ emoji: string; count: number; mine: boolean }> {
    const reactions = msg.reactions || {};
    const map = new Map<string, { count: number; mine: boolean }>();
    for (const [uid, emoji] of Object.entries(reactions)) {
      if (!emoji) continue;
      const prev = map.get(emoji) || { count: 0, mine: false };
      prev.count += 1;
      if (uid === this.currentUser?.uid) prev.mine = true;
      map.set(emoji, prev);
    }
    return Array.from(map.entries()).map(([emoji, data]) => ({ emoji, ...data }));
  }

  shouldShowDateSeparator(index: number): boolean {
    if (index === 0) return true;
    const prev = this.toDate(this.messages[index - 1]?.createdAt);
    const curr = this.toDate(this.messages[index]?.createdAt);
    return prev.toDateString() !== curr.toDateString();
  }

  formatDateSeparator(ts: any): string {
    const date = this.toDate(ts);
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);

    if (date.toDateString() === today.toDateString()) return 'Today';
    if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
    return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  formatTime(ts: any): string {
    if (!ts) return '';
    const date = this.toDate(ts);
    return date.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
  }

  formatListTime(ts: any): string {
    if (!ts) return '';
    const date = this.toDate(ts);
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);

    if (date.toDateString() === today.toDateString()) {
      return date.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
    }
    if (date.toDateString() === yesterday.toDateString()) {
      return 'Yesterday';
    }
    return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  }

  formatFileSize(bytes?: number): string {
    if (!bytes) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  private toDate(ts: any): Date {
    const ms = this.chatService.toMillis(ts);
    return ms ? new Date(ms) : new Date();
  }

  private isNearBottom(): boolean {
    const el = this.messagesContainer?.nativeElement;
    if (!el) return true;
    return el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  }

  private scrollToBottom(): void {
    setTimeout(() => {
      const el = this.messagesContainer?.nativeElement;
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
    }, 60);
  }

  trackByRoomId(_index: number, room: ChatRoom): string {
    return room.id;
  }

  trackByContactId(_index: number, c: ChatContact): string {
    return c.uid;
  }

  trackByMsgId(_index: number, m: ChatMessage): string {
    return m.id || `${m.senderId}-${this.chatService.toMillis(m.createdAt)}`;
  }
}
