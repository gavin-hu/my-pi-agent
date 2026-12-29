/**
 * Wire and domain types for the WeChat bridge.
 *
 * The wire types mirror the subset of the Weixin iLink bot protocol the bridge
 * uses (see `Tencent/openclaw-weixin` `docs/protocol.md`); the domain types are
 * the persisted credentials, cursor, and peer state.
 */

import type { PeerLanguage } from "./text/language.ts";

/** One content item inside a message (`type` 1 = text). */
export interface MessageItem {
	type?: number;
	msg_id?: string;
	text_item?: { text?: string };
	image_item?: ImageItem;
	voice_item?: VoiceItem;
	file_item?: FileItem;
	video_item?: VideoItem;
}

/** CDN media reference; `aes_key` is base64-encoded bytes in JSON. */
export interface CDNMedia {
	encrypt_query_param?: string;
	aes_key?: string;
	encrypt_type?: number;
	/** Full download URL, preferred over a constructed one. */
	full_url?: string;
}

/** `image_item`; `aeskey` is a raw 16-byte AES key as hex, preferred inbound. */
export interface ImageItem {
	media?: CDNMedia;
	thumb_media?: CDNMedia;
	aeskey?: string;
	url?: string;
	mid_size?: number;
	thumb_size?: number;
}

/** `voice_item`; a transcript may be present in `text`. */
export interface VoiceItem {
	media?: CDNMedia;
	encode_type?: number;
	sample_rate?: number;
	playtime?: number;
	text?: string;
}

/** `file_item`; `len` is the plaintext byte count as a decimal string. */
export interface FileItem {
	media?: CDNMedia;
	file_name?: string;
	md5?: string;
	len?: string;
}

/** `video_item` (typed but not downloaded by this bridge). */
export interface VideoItem {
	media?: CDNMedia;
	video_size?: number;
	play_length?: number;
}

/** An inbound Weixin message (the fields the bridge reads). */
export interface WeixinMessage {
	seq?: number;
	message_id?: number;
	from_user_id?: string;
	to_user_id?: string;
	/**
	 * A group message's room, declared by the protocol as "when applicable".
	 *
	 * Nothing routes on it: only the account's owner is answered, so the sender is
	 * the only key the bridge reads.
	 */
	group_id?: string;
	/** The conversation the message belongs to, when the protocol supplies one. */
	session_id?: string;
	message_type?: number;
	message_state?: number;
	item_list?: MessageItem[];
	context_token?: string;
}

/** A stored bot account; the file holds one, and a session binds to it by key. */
export interface BotCredentials {
	botToken: string;
	ilinkUserId: string;
	ilinkBotId: string;
	baseUrl: string;
	createdAt: number;
}

/**
 * Persisted `<agent-dir>/wechat/credentials.json`: the one account this bridge runs.
 *
 * A file an older version wrote as a map of accounts (`accounts` plus the
 * `activeAccount` pointer) is still read: its active entry, else its first.
 */
export interface CredentialsFile {
	account?: BotCredentials;
}

/** One addressed text destination: the peer and the reply token that carries it. */
export interface MessageTarget {
	peer: string;
	contextToken?: string;
}

/** The conversation's record: the reply token and the last inbound time. */
export interface OwnerRecord {
	lastContextToken?: string;
	lastSeen: number;
}

/** Persisted `<agent-dir>/wechat/state.json`. */
export interface WechatState {
	cursor: string;
	ownerId?: string;
	/** The one conversation's reply token and last inbound time. */
	owner?: OwnerRecord;
	/** Recently handled inbound ids, so a replay is answered once. */
	seen?: SeenMessage[];
}

/** One handled inbound message. */
export interface SeenMessage {
	id: number;
	/** Epoch milliseconds; entries older than the window are pruned. */
	at: number;
}

/** A queued inbound message awaiting a turn. */
export interface InboundItem {
	peer: string;
	contextToken?: string;
	text: string;
	media: MediaRef[];
	/** The peer's language, decided from this message. */
	language: PeerLanguage;
	/** The server message id, recorded durably when the message reaches the hand-off. */
	messageId?: number;
}

/** An inbound image to download, decrypt, and attach to the turn. */
export interface ImageRef {
	kind: "image";
	media: CDNMedia;
	/** Hex key from `image_item.aeskey`, when present. */
	aeskey?: string;
}

/** An inbound file to download, decrypt, and save for the agent. */
export interface FileRef {
	kind: "file";
	media: CDNMedia;
	fileName: string;
	/**
	 * Hex md5 of the plaintext, from `file_item.md5`.
	 *
	 * The CDN stores one blob per content, so a repeat of a file carries a key that
	 * never encrypted it, and this hash is what finds the copy already on disk.
	 */
	md5?: string;
}

/** A downloadable inbound attachment (video is not handled). */
export type MediaRef = ImageRef | FileRef;

/** `get_bot_qrcode` response. */
export interface QrResponse {
	qrcode: string;
	imgContent: string;
}

/** `get_qrcode_status` response. */
export interface QrStatus {
	status: string;
	botToken?: string;
	ilinkBotId?: string;
	baseUrl?: string;
	ilinkUserId?: string;
}

/** `getupdates` response. */
export interface UpdatesResponse {
	ret?: number;
	errcode?: number;
	msgs: WeixinMessage[];
	buf: string;
	timeoutMs?: number;
}

/** `sendmessage` response. */
export interface SendResponse {
	ret?: number;
	errcode?: number;
	/** The server's own description of a rejected send, when it sends one. */
	errmsg?: string;
}

/** `getconfig` response: the per-user typing ticket. */
export interface GetConfigResponse {
	ret?: number;
	errcode?: number;
	typingTicket?: string;
}

/** `sendtyping` response (the body is not relied on). */
export interface SendTypingResponse {
	ret?: number;
	errcode?: number;
}

/** The outcome of one owner-bound send; every outbound caller reports the same shape. */
export interface SendResult {
	ok: boolean;
	error?: string;
}
