import { describe, expect, test } from 'bun:test';
import { installPrismFilter } from 'packages/obsidian/src/PrismPlugin';
import type { hooks as PrismHooks } from 'prismjs';

const HOOK_NAME = 'before-all-elements-highlight';

function makePrism() {
	const other: PrismHooks.HookCallback = () => {};
	const callbacks: PrismHooks.HookCallback[] = [other];
	const hooks = {
		all: { [HOOK_NAME]: callbacks },
		add(name: string, callback: PrismHooks.HookCallback): void {
			expect(name).toBe(HOOK_NAME);
			callbacks.push(callback);
		},
	} as unknown as Pick<typeof PrismHooks, 'add' | 'all'>;
	return { prism: { hooks }, callbacks, other };
}

describe('installPrismFilter', () => {
	test('keeps Prism off Shiki blocks only', async () => {
		const { prism, callbacks } = makePrism();
		await installPrismFilter(Promise.resolve(prism)).ready;

		const container = document.createElement('div');
		container.className = 'expressive-code';
		const shikiCode = container.appendChild(document.createElement('pre')).appendChild(document.createElement('code'));
		const otherCode = document.createElement('code');
		const env = { elements: [shikiCode, otherCode] };
		callbacks[1](env);
		// compared by identity: a failed toEqual on DOM nodes prints megabytes
		expect(env.elements.map(element => element === otherCode)).toEqual([true]);
	});

	test('remove takes out its own hook and no other', async () => {
		const { prism, callbacks, other } = makePrism();
		const filter = installPrismFilter(Promise.resolve(prism));
		await filter.ready;
		expect(callbacks).toHaveLength(2);

		filter.remove();
		expect(callbacks).toEqual([other]);
		filter.remove();
		expect(callbacks).toEqual([other]);
	});

	test('removed before Prism loads, it never adds a hook', async () => {
		const { prism, callbacks, other } = makePrism();
		const loading = Promise.withResolvers<typeof prism>();
		const filter = installPrismFilter(loading.promise);

		filter.remove();
		loading.resolve(prism);
		await filter.ready;
		expect(callbacks).toEqual([other]);
	});
});
