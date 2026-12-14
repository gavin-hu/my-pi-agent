/**
 * The front door has one picture, and its alt is the one description of it.
 *
 * The hero is the only image on a page a release re-reads, and the two things it can get wrong are
 * silent: an alt that describes the previous picture (every gate still green, a blind reader told
 * about a screenshot that is not there) and an alt that names the version the header already prints
 * (true for one release, wrong for ever after). Both are text, so both are checked here.
 *
 * What the alt must name comes from the story that draws the frame: `stories.ts` says which
 * capabilities the `pack` shot proves, and the alt has to say each of them — so a hero that starts
 * proving a fifth pack fails this law until its description catches up. The window's own size, the
 * frame's fingerprint, and the pixels are the screenshot suites' business, not a law's.
 */

import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** The image the front door leads with: its source, and the alt a reader who cannot see it is given. */
export interface Hero {
	src: string;
	alt: string;
}

/** A markdown image: its alt text, then its destination. */
const IMAGE = /!\[([^\]]*)\]\(([^)\s]+)\)/gu;

/** The story whose shot is the hero. */
const STORY = "the-whole-pack";

/** The shot that story draws the front door from. */
const SHOT = "pack";

/** Every image `markdown` loads, in reading order. */
function images(markdown: string): Hero[] {
	return [...markdown.matchAll(IMAGE)].map((match) => ({ alt: match[1] ?? "", src: match[2] ?? "" }));
}

/** Whether an image is a file here rather than a badge served from elsewhere. */
function local(src: string): boolean {
	return !/^(?:https?:|\/\/|data:)/u.test(src);
}

/** The hero: the one image on the page that is a file here rather than a badge served from elsewhere. */
export function heroOf(markdown: string): Hero | undefined {
	return images(markdown).find((image) => local(image.src));
}

/** The capabilities the hero's own story says the shot proves, read from the module that states them. */
function provedCapabilities(tree: Tree): string[] {
	const text = tree.text("scripts/screens/stories.ts") ?? "";
	const at = text.indexOf(`id: "${STORY}"`);
	if (at < 0) return [];
	const shot = new RegExp(`name: "${SHOT}"[^}]*proves: \\[([^\\]]*)\\]`, "u").exec(text.slice(at));
	if (shot?.[1] === undefined) return [];
	return [...shot[1].matchAll(/"([^"]+)"/gu)].map((match) => match[1] ?? "").filter(Boolean);
}

/** The words in an alt, by the split prose is measured with. */
function words(text: string): number {
	return text.split(/\s+/u).filter(Boolean).length;
}

/** Whether `name` is one of the words in `text`, case aside. */
function names(text: string, name: string): boolean {
	return new RegExp(`\\b${name}\\b`, "iu").test(text);
}

export const heroAlt: Law = {
	id: "hero-alt",
	why: "the front door's one picture has one alt, under 60 words, naming no version and every capability the frame proves",
	check(tree: Tree): string[] {
		const readme = tree.text("README.md") ?? "";
		const hero = heroOf(readme);
		if (hero === undefined) return ["README.md: no local image, so the front door leads with no picture"];
		const others = images(readme).filter((image) => local(image.src) && image.src !== hero.src);
		const problems: string[] = [];
		if (others.length > 0) {
			problems.push(`README.md: ${others.length} more picture(s) beside the hero — the front door leads with one`);
		}
		const path = hero.src.replace(/^\.\//, "");
		if (!tree.paths().includes(path))
			problems.push(`README.md: the hero is ${hero.src}, which this tree does not hold`);
		if (hero.alt.trim() === "")
			problems.push("README.md: the hero has no alt, so a reader without the picture has nothing");
		const count = words(hero.alt);
		if (count > 60)
			problems.push(`README.md: the hero's alt is ${count} words; a description is a sentence, not a caption`);
		const version = /\bv?\d+\.\d+\.\d+\b/u.exec(hero.alt);
		if (version !== null) {
			problems.push(
				`README.md: the hero's alt names ${version[0]} — the header prints the current version, so an alt naming one goes stale at every release`,
			);
		}
		const proved = provedCapabilities(tree);
		if (proved.length === 0) problems.push(`${STORY}/${SHOT}: the story proves nothing, so this law is vacuous`);
		for (const capability of proved) {
			if (!names(hero.alt, capability))
				problems.push(`README.md: the hero proves ${capability} and its alt never says so`);
		}
		// The card the npm gallery renders is the same picture: a manifest naming another file shows a
		// screen this page does not.
		const manifest = JSON.parse(tree.text("package.json") ?? "{}") as { pi?: { image?: string } };
		const image = manifest.pi?.image;
		if (image === undefined || !image.endsWith(hero.src.replace(/^\.\//, ""))) {
			problems.push(`package.json: pi.image is ${image ?? "absent"}, and the front door's hero is ${hero.src}`);
		}
		return problems;
	},
	broken(tree: Tree): Tree {
		// The alt's version, which is true for one release and wrong for every one after it.
		const readme = tree.text("README.md") ?? "";
		const hero = heroOf(readme);
		if (hero === undefined) return withFiles(tree, { "README.md": "# no picture\n" });
		return withFiles(tree, {
			"README.md": readme.replace(`![${hero.alt}](${hero.src})`, `![${hero.alt} — v0.35.0](${hero.src})`),
		});
	},
};
