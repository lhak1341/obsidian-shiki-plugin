import { describe, expect, mock, spyOn, test } from 'bun:test';
import type { MarkdownPostProcessor } from 'obsidian';
import { CodeBlockProcessors, type CodeBlockHandler, type CodeBlockRenderer } from 'packages/obsidian/src/CodeBlockProcessors';

/** Mirrors Obsidian's two registries, including the throw on a language that already has a handler. */
class FakeRenderer implements CodeBlockRenderer {
	readonly reading = new Map<MarkdownPostProcessor, { language: string; handler: CodeBlockHandler; sortOrder?: number }>();
	readonly livePreview = new Map<string, CodeBlockHandler>();
	private readonly created = new Map<MarkdownPostProcessor, { language: string; handler: CodeBlockHandler }>();

	createCodeBlockPostProcessor(language: string, handler: CodeBlockHandler): MarkdownPostProcessor {
		const processor: MarkdownPostProcessor = () => {};
		this.created.set(processor, { language, handler });
		return processor;
	}
	registerPostProcessor(processor: MarkdownPostProcessor, sortOrder?: number): void {
		this.reading.set(processor, { ...this.created.get(processor)!, sortOrder });
	}
	unregisterPostProcessor(processor: MarkdownPostProcessor): void {
		this.reading.delete(processor);
	}
	registerCodeBlockPostProcessor(language: string, handler: CodeBlockHandler): void {
		if (this.livePreview.has(language)) throw new Error(`${language} is already registered`);
		this.livePreview.set(language, handler);
	}
	unregisterCodeBlockPostProcessor(language: string): void {
		this.livePreview.delete(language);
	}

	get readingLanguages(): string[] {
		return [...this.reading.values()].map(p => p.language).sort();
	}
	get livePreviewLanguages(): string[] {
		return [...this.livePreview.keys()].sort();
	}
}

function setup() {
	const renderer = new FakeRenderer();
	const createHandler = mock((_language: string): CodeBlockHandler => () => {});
	const onChange = mock(() => {});
	return { renderer, createHandler, onChange, processors: new CodeBlockProcessors({ renderer, createHandler, onChange }) };
}

describe('CodeBlockProcessors', () => {
	test('first sync registers every language for Reading view and Live Preview', () => {
		const { renderer, processors } = setup();

		expect(processors.sync(['js', 'ts'])).toBe(true);
		expect(renderer.readingLanguages).toEqual(['js', 'ts']);
		expect(renderer.livePreviewLanguages).toEqual(['js', 'ts']);
	});

	test('both views share one handler, and the Reading view processor runs late', () => {
		const { renderer, processors } = setup();
		processors.sync(['js']);

		const [reading] = renderer.reading.values();
		expect(renderer.livePreview.get('js')).toBe(reading.handler);
		expect(reading.sortOrder).toBe(1000);
	});

	test('a newly excluded language is unregistered from both views', () => {
		const { renderer, processors } = setup();
		processors.sync(['js', 'ts']);

		expect(processors.sync(['ts'])).toBe(true);
		expect(renderer.readingLanguages).toEqual(['ts']);
		expect(renderer.livePreviewLanguages).toEqual(['ts']);
		expect(processors.has('js')).toBe(false);
	});

	test('a newly added custom language is registered without recreating the others', () => {
		const { renderer, createHandler, processors } = setup();
		processors.sync(['js']);

		expect(processors.sync(['js', 'mylang'])).toBe(true);
		expect(renderer.livePreviewLanguages).toEqual(['js', 'mylang']);
		expect(createHandler.mock.calls).toEqual([['js'], ['mylang']]);
	});

	test('each sync that changes the set notifies once, an unchanged one not at all', () => {
		const { onChange, processors } = setup();
		processors.sync(['js', 'ts']);
		expect(onChange).toHaveBeenCalledTimes(1);

		expect(processors.sync(['ts', 'js'])).toBe(false);
		expect(onChange).toHaveBeenCalledTimes(1);

		processors.clear();
		expect(onChange).toHaveBeenCalledTimes(2);
	});

	test('a language another plugin owns is skipped whole, left alone on clear, and retried', () => {
		const warn = spyOn(console, 'warn').mockImplementation(() => {});
		try {
			const { renderer, processors } = setup();
			const theirs: CodeBlockHandler = () => {};
			renderer.registerCodeBlockPostProcessor('sql', theirs);

			expect(processors.sync(['js', 'sql'])).toBe(true);
			expect(warn).toHaveBeenCalledTimes(1);
			expect(processors.has('sql')).toBe(false);
			expect(renderer.readingLanguages).toEqual(['js']);

			processors.clear();
			expect(renderer.livePreview.get('sql')).toBe(theirs);

			renderer.unregisterCodeBlockPostProcessor('sql');
			expect(processors.sync(['sql'])).toBe(true);
			expect(renderer.readingLanguages).toEqual(['sql']);
		} finally {
			warn.mockRestore();
		}
	});

	test('clear leaves a released language that another plugin has since claimed', () => {
		const { renderer, processors } = setup();
		processors.sync(['js', 'sql']);
		processors.sync(['js']);
		const theirs: CodeBlockHandler = () => {};
		renderer.registerCodeBlockPostProcessor('sql', theirs);

		processors.clear();
		expect(renderer.reading.size).toBe(0);
		expect([...renderer.livePreview]).toEqual([['sql', theirs]]);
	});
});
