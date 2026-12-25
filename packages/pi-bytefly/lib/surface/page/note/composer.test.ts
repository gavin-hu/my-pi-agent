import { describe, expect, test } from "bun:test";
import { checkComposerText, clipQuote, submitOnModEnter } from "./composer.ts";

describe("the shared composer protocol", () => {
	test("checks trimmed text against empty and max-length refusals", () => {
		expect(checkComposerText("   ", 10)).toEqual({ ok: false, reason: "empty" });
		expect(checkComposerText(" hello ", 10)).toEqual({ ok: true, text: "hello" });
		expect(checkComposerText("01234567890", 10)).toEqual({ ok: false, reason: "too-long" });
	});

	test("clips a quote and reports whether it was cut", () => {
		expect(clipQuote("short", 10)).toEqual({ quote: "short", clipped: false });
		expect(clipQuote("0123456789abc", 10)).toEqual({ quote: "0123456789", clipped: true });
	});

	test("submits on Ctrl/Cmd+Enter, guarding IME and Alt presses", () => {
		let listener:
			| ((event: {
					key: string;
					ctrlKey?: boolean;
					metaKey?: boolean;
					altKey?: boolean;
					isComposing?: boolean;
					keyCode?: number;
					preventDefault(): void;
			  }) => void)
			| undefined;
		let submitted = 0;
		submitOnModEnter(
			{
				addEventListener: (_type, run) => {
					listener = run;
				},
			},
			() => {
				submitted += 1;
			},
		);
		let prevented = 0;
		const event = (over: Record<string, unknown>) => ({
			key: "Enter",
			ctrlKey: true,
			preventDefault: () => {
				prevented += 1;
			},
			...over,
		});
		listener?.(event({}) as never);
		expect(submitted).toBe(1);
		expect(prevented).toBe(1);
		listener?.(event({ ctrlKey: false, metaKey: true }) as never);
		expect(submitted).toBe(2);
		listener?.(event({ isComposing: true }) as never);
		listener?.(event({ keyCode: 229 }) as never);
		listener?.(event({ altKey: true }) as never);
		listener?.(event({ ctrlKey: false, metaKey: false }) as never);
		listener?.(event({ key: "a" }) as never);
		expect(submitted).toBe(2);
		expect(prevented).toBe(2);
	});
});
