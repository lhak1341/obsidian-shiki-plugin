import type { MarkdownPostProcessor, MarkdownPostProcessorContext } from 'obsidian';

export type CodeBlockHandler = (source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => Promise<void> | void;

/**
 * The static side of Obsidian's `MarkdownPreviewRenderer`. The `*CodeBlockPostProcessor` register
 * calls are missing from its typings: they fill the per-language table Live Preview reads, while
 * `registerPostProcessor` reaches Reading view only.
 */
export interface CodeBlockRenderer {
	createCodeBlockPostProcessor(language: string, handler: CodeBlockHandler): MarkdownPostProcessor;
	registerPostProcessor(processor: MarkdownPostProcessor, sortOrder?: number): void;
	unregisterPostProcessor(processor: MarkdownPostProcessor): void;
	/** Throws when any plugin already handles the language. */
	registerCodeBlockPostProcessor(language: string, handler: CodeBlockHandler): void;
	/** Removes whichever handler the language has, so call it only for languages registered here. */
	unregisterCodeBlockPostProcessor(language: string): void;
}

export interface CodeBlockProcessorsHost {
	renderer: CodeBlockRenderer;
	createHandler(language: string): CodeBlockHandler;
	/** Runs once per sync that changed the set; open editors need telling to rebuild their blocks. */
	onChange(): void;
}

const SORT_ORDER = 1000;

/**
 * Keeps one code block handler per highlighted language, registered for both Reading view and Live
 * Preview. `sync` runs after every highlighter load, because excluded and custom languages change
 * the set without a plugin restart, and `registerMarkdownCodeBlockProcessor`, which makes the same
 * two registrations, offers no way to undo them before the plugin unloads.
 */
export class CodeBlockProcessors {
	private readonly host: CodeBlockProcessorsHost;
	private readonly byLanguage = new Map<string, MarkdownPostProcessor>();

	constructor(host: CodeBlockProcessorsHost) {
		this.host = host;
	}

	/** Registers processors for new languages and removes those for dropped ones. Returns whether the set changed. */
	sync(languages: readonly string[]): boolean {
		const { renderer } = this.host;
		const wanted = new Set(languages);
		let changed = false;

		for (const [language, processor] of this.byLanguage) {
			if (!wanted.has(language)) {
				renderer.unregisterCodeBlockPostProcessor(language);
				renderer.unregisterPostProcessor(processor);
				this.byLanguage.delete(language);
				changed = true;
			}
		}

		for (const language of wanted) {
			if (this.byLanguage.has(language)) continue;
			try {
				this.byLanguage.set(language, this.register(language));
				changed = true;
			} catch (e) {
				// some languages break Obsidian's code block processor, others belong to another plugin; skip them rather than abort the sync
				console.warn(`Failed to register code block processor for ${language}.`, e);
			}
		}

		if (changed) this.host.onChange();
		return changed;
	}

	has(language: string): boolean {
		return this.byLanguage.has(language);
	}

	clear(): void {
		this.sync([]);
	}

	private register(language: string): MarkdownPostProcessor {
		const { renderer } = this.host;
		const handler = this.host.createHandler(language);
		const processor = renderer.createCodeBlockPostProcessor(language, handler);
		// first, because it throws for a language another plugin owns: the other way round, the
		// Reading view processor would stay registered with nothing tracking it
		renderer.registerCodeBlockPostProcessor(language, handler);
		renderer.registerPostProcessor(processor, SORT_ORDER);
		return processor;
	}
}
