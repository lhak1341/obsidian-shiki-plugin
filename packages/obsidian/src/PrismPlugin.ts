import type { hooks as PrismHooks } from 'prismjs';

interface PrismWithHooks {
	hooks: Pick<typeof PrismHooks, 'add' | 'all'>;
}

const HOOK_NAME = 'before-all-elements-highlight';
const SHIKI_CODE_SELECTOR = 'div.expressive-code pre code';

/**
 * Keeps Prism's `highlightAll` off the code blocks Shiki rendered. `remove` may be called before
 * Prism has loaded (the plugin was disabled meanwhile); the hook is then never added.
 */
export function installPrismFilter(prism: Promise<PrismWithHooks>): { ready: Promise<void>; remove: () => void } {
	let removed = false;
	let hooks: PrismWithHooks['hooks'] | undefined;

	const filter: PrismHooks.HookCallback = env => {
		env.elements = (env.elements as Element[]).filter(element => !element.matches(SHIKI_CODE_SELECTOR));
	};

	return {
		ready: prism.then(loaded => {
			if (removed) return;
			hooks = loaded.hooks;
			hooks.add(HOOK_NAME, filter);
		}),
		remove: (): void => {
			removed = true;
			// Prism has no call to remove a hook, but it exposes the list
			const callbacks = hooks?.all[HOOK_NAME];
			const index = callbacks?.indexOf(filter) ?? -1;
			if (index !== -1) callbacks?.splice(index, 1);
		},
	};
}
