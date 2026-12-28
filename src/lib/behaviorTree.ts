import type { Behavior } from "./Behavior";
import { getPlayerOrThrow } from "./components";
import {
	Check,
	Do,
	InDarkness,
	Interrupt,
	Inverter,
	LaserSight,
	Once,
	Parallel,
	RandomSelector,
	Repeat,
	Selector,
	Sequence,
	Wait,
} from "./behaviors";

/**
 * Helpers for building behavior trees without the boilerplate.
 *
 * Every helper returns a `Creator` (a function that makes a fresh node)
 * rather than a node, so a tree is built once and still produces new nodes
 * every time a branch runs.
 *
 * Because the tree is built once, it should be treated as fixed data: the
 * options passed to `act()` never change. Anything that changes during a
 * fight should be read by a node while it runs instead, eg: `check()` for a
 * condition, `cycle()` to take turns, or an option that accepts a function.
 * If two phases need different options, build a branch for each. For options
 * that should change every time (eg: a random duration), use `fresh()`.
 *
 * ```ts
 * constructNewBehaviorFor(state: string) {
 * 	return tree(state, loop(act(Roar), wait(500)));
 * }
 * ```
 */

export type Creator = () => Behavior;

type NodeClass = new (name: string, ...args: any[]) => Behavior;
type NodeArgs<C> = C extends new (name: string, ...args: infer A) => Behavior
	? A
	: never;

/**
 * Every node needs a name but only the root's matters (BaseMonster compares
 * it to the current state) so `tree()` renames the root.
 */
const nodeName = "tree";

/**
 * Create the root node of a tree for `BaseMonster.constructNewBehaviorFor()`.
 */
export function tree(state: string, root: Creator): Behavior {
	const behavior = root();
	behavior.name = state;
	return behavior;
}

/**
 * Any behavior node, eg: `act(Leap, { shakeOnLand: true })`.
 */
export function act<C extends NodeClass>(
	nodeClass: C,
	...args: NodeArgs<C>
): Creator {
	return () => new nodeClass(nodeName, ...args);
}

/**
 * Run children in order until one fails.
 */
export function seq(...creators: Creator[]): Creator {
	return () => new Sequence(nodeName, { creators });
}

/**
 * Run the children in order forever.
 */
export function loop(...creators: Creator[]): Creator {
	return () => new Sequence(nodeName, { creators, loopIf: () => true });
}

/**
 * Run children in order until one succeeds.
 */
export function sel(...creators: Creator[]): Creator {
	return () => new Selector(nodeName, { creators });
}

/**
 * Run all children at once; succeeds when all of them have succeeded.
 */
export function parallel(...creators: Creator[]): Creator {
	return () => new Parallel(nodeName, { creators });
}

/**
 * Run one child each time, taking turns in order.
 */
export function cycle(...creators: Creator[]): Creator {
	let next = 0;
	return () => {
		const creator = creators[next % creators.length];
		next++;
		return creator();
	};
}

/**
 * Run children in a random (optionally weighted) order until one succeeds.
 * With `avoidRepeatKey`, the same child will not be tried first twice in a
 * row.
 */
export function random(
	options: { avoidRepeatKey?: string },
	...choices: Array<Creator | { weight: number; creator: Creator }>
): Creator {
	return () =>
		new RandomSelector(nodeName, {
			avoidRepeatKey: options.avoidRepeatKey,
			choices: choices.map((choice) =>
				typeof choice === "function" ? { creator: choice } : choice
			),
		});
}

/**
 * Run the child only the first time this node is reached.
 */
export function once(key: string, creator: Creator): Creator {
	return () => new Once(nodeName, { key, creator });
}

/**
 * Run the child `count` times, stopping if it fails.
 */
export function repeat(count: number, creator: Creator): Creator {
	return () => new Repeat(nodeName, { count, createBehavior: creator });
}

/**
 * Run the child, stopping it early (and succeeding) once the condition is
 * true. Only for children that clean up after themselves, like Tired.
 */
export function until(condition: () => boolean, creator: Creator): Creator {
	return () => new Interrupt(nodeName, { condition, creator });
}

/**
 * Run the children in order, over and over, as long as the condition is
 * true. It's checked before each pass and again if a child fails.
 */
export function loopWhile(
	condition: () => boolean,
	...creators: Creator[]
): Creator {
	return seq(
		check(condition),
		() => new Sequence(nodeName, { creators, loopIf: condition })
	);
}

/**
 * Invert the result of the child.
 */
export function not(creator: Creator): Creator {
	return () => new Inverter(nodeName, creator);
}

/**
 * Run the child but succeed even if it fails.
 */
export function optional(creator: Creator): Creator {
	return sel(
		creator,
		run(() => {})
	);
}

/**
 * Succeed if the condition is true, otherwise fail.
 */
export function check(condition: () => boolean): Creator {
	return () => new Check(nodeName, condition);
}

/**
 * Run a function and succeed.
 */
export function run(action: () => void): Creator {
	return () => new Do(nodeName, action);
}

/**
 * Run children in order with the room dark, turning the lights back on after.
 * The monster trails wisps of `glowColor` (if set) so it can be seen.
 */
export function dark(
	options: { glowColor?: number },
	...creators: Creator[]
): Creator {
	return () =>
		new InDarkness(nodeName, { ...options, creator: seq(...creators) });
}

/**
 * Build the child again each time this node runs, so its options can change
 * every time, eg: `fresh(() => act(Idle, "down", Phaser.Math.Between(800, 1200)))`.
 */
export function fresh(build: () => Creator): Creator {
	return () => build()();
}

/**
 * Do nothing for `ms` milliseconds.
 */
export function wait(ms: number): Creator {
	return () => new Wait(nodeName, ms);
}

type Point = { x: number; y: number };
type LaserSightOptions = NonNullable<
	ConstructorParameters<typeof LaserSight>[1]
>;

/**
 * Aim a laser at the player, then attack where it pointed.
 *
 * ```ts
 * withAim({ color, postAttackTime: 500 }, (target) =>
 * 	act(VineLash, { targetPosition: target })
 * )
 * ```
 */
export function withAim(
	laser: Omit<LaserSightOptions, "onTarget">,
	attack: (target: () => Point | undefined) => Creator
): Creator {
	let target: Point | undefined;
	return seq(
		act(LaserSight, {
			...laser,
			onTarget: (aimedAt) => {
				target = aimedAt;
			},
		}),
		attack(() => target)
	);
}

/**
 * True if the player's center is within `range` of the sprite's center. Use
 * with `check()`, eg: `check(() => isPlayerWithin(this, 64))`.
 */
export function isPlayerWithin(
	sprite: Phaser.GameObjects.Sprite,
	range: number
): boolean {
	const body = sprite.body as Phaser.Physics.Arcade.Body | null;
	if (!body) {
		return false;
	}
	return (
		Phaser.Math.Distance.BetweenPoints(
			body.center,
			getPlayerOrThrow().body.center
		) <= range
	);
}
