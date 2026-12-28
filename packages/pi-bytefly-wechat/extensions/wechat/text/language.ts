/**
 * The language a peer is answered in.
 *
 * A leaf because the wire types name `PeerLanguage` while the text helpers read the wire items;
 * keeping the language here lets both depend on it without either reaching the other.
 */

/** The language a peer is answered in. */
export type PeerLanguage = "zh" | "en";

const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

/** The language to answer `text` in: Chinese when it contains CJK characters. */
export function peerLanguage(text: string): PeerLanguage {
	return CJK.test(text) ? "zh" : "en";
}
