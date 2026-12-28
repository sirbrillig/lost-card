import {
	DashTowardPlayer,
	IceBeam,
	LaserSight,
	Leap,
	LightningBolt,
	PowerUp,
	RangedFireBall,
	Roar,
	RootEruption,
	SeedVolley,
	Shockwave,
	Telegraph,
	WaitForActive,
} from "./behaviors";
import {
	type Creator,
	act,
	check,
	loop,
	once,
	parallel,
	run,
	sel,
	seq,
	wait,
} from "./behaviorTree";
import type { BaseMonster } from "../monsters/BaseMonster";

/**
 * Behaviors shared by the bosses: the shape of a boss fight and attacks that
 * more than one boss uses. Each returns a `Creator` like the helpers in
 * `behaviorTree.ts`, so they can be dropped into any tree.
 *
 * Attacks that end in a rest take it as an option because bosses rest in
 * different ways (eg: FinalBoss tracks its rests to time its counter blast).
 */

type Point = { x: number; y: number };
type TelegraphOptions = NonNullable<ConstructorParameters<typeof Telegraph>[1]>;
type WaitForActiveOptions = NonNullable<
	ConstructorParameters<typeof WaitForActive>[1]
>;
type LaserSightOptions = NonNullable<
	ConstructorParameters<typeof LaserSight>[1]
>;

/**
 * A phase after the first. `name` must be unique per boss since it's used to
 * run `start` only once.
 */
export interface BossPhase {
	name: string;
	when: () => boolean;
	// Runs once when the phase begins, eg: `enrage()`.
	start?: Creator;
	cycle: Creator;
}

/**
 * Wait for the player to arrive (the boss can't be hurt until then), then
 * roar.
 */
export function bossIntro(options?: WaitForActiveOptions): Creator {
	return seq(act(WaitForActive, { invulnerable: true, ...options }), act(Roar));
}

/**
 * The whole fight: the intro, then the first phase's cycle over and over until
 * a later phase's condition is true. Later phases win over earlier ones, so
 * list them in the order they happen.
 *
 * ```ts
 * bossFight({
 * 	phases: [
 * 		this.#createPhaseOneCycle(),
 * 		{
 * 			name: "enrage",
 * 			when: healthBelow(this, 0.5),
 * 			start: enrage(this.#createDive()),
 * 			cycle: this.#createPhaseTwoCycle(),
 * 		},
 * 	],
 * })
 * ```
 */
export function bossFight({
	intro = bossIntro(),
	phases: [firstPhase, ...laterPhases],
}: {
	intro?: Creator;
	phases: [Creator, ...BossPhase[]];
}): Creator {
	return loop(
		once("intro", intro),
		sel(
			...[...laterPhases]
				.reverse()
				.map((phase) =>
					seq(
						check(phase.when),
						...(phase.start ? [once(phase.name, phase.start)] : []),
						phase.cycle
					)
				),
			firstPhase
		)
	);
}

/**
 * A condition for `bossFight()` that's true once the boss is at or below this
 * fraction of its health.
 */
export function healthBelow(boss: BaseMonster, ratio: number): () => boolean {
	return () => boss.getHealthRatio() <= ratio;
}

/**
 * Roar, then show off a new attack.
 */
export function enrage(...creators: Creator[]): Creator {
	return seq(
		act(Roar),
		// The roar stuns the player so give them a moment to get moving.
		wait(400),
		...creators
	);
}

/**
 * Remember where the boss is, run the child (which presumably moves it
 * somewhere), then leap back.
 */
export function returnHome(
	sprite: Phaser.GameObjects.Sprite,
	creator: Creator
): Creator {
	const home = { x: 0, y: 0 };
	return seq(
		run(() => {
			home.x = sprite.x;
			home.y = sprite.y;
		}),
		creator,
		act(Leap, { targetPosition: home, shakeOnLand: true })
	);
}

/**
 * Show a laser aimed at the player, then attack where it pointed. The aim
 * line is visible and drawn from the boss's center unless told otherwise.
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
			isHidden: false,
			fromCenter: true,
			...laser,
			onTarget: (aimedAt) => {
				target = aimedAt;
			},
		}),
		attack(() => target)
	);
}

/**
 * Outline the area around the boss while it winds up, then blast it. The
 * telegraph lasts as long as the warning; `recovery` is the pause after.
 */
export function shockwaveBurst({
	warnTime,
	radius,
	duration,
	color,
	telegraph,
	recovery,
}: {
	warnTime: number;
	radius: number;
	duration: number;
	color: number;
	telegraph: Omit<TelegraphOptions, "duration">;
	recovery: number;
}): Creator {
	return seq(
		parallel(
			act(Telegraph, { duration: warnTime, ...telegraph }),
			act(Shockwave, { radius, duration, color, warnTime })
		),
		wait(recovery)
	);
}

/**
 * Lines of thorns (or fire) burst from the ground toward the player three
 * times, each aimed at wherever the player went.
 */
export function eruptions({
	color,
	appearance,
	telegraph,
}: {
	color: number;
	appearance?: "thorns" | "fire";
	telegraph?: Omit<TelegraphOptions, "duration">;
}): Creator {
	const eruption = act(RootEruption, { count: 18, color, appearance });
	return seq(
		act(Telegraph, { duration: 600, shake: 1, dust: true, ...telegraph }),
		parallel(eruption, seq(wait(900), eruption), seq(wait(1800), eruption))
	);
}

/**
 * Lightning strikes where the player is standing. The last bolt is big enough
 * that it's easiest to dash away from it.
 */
export function lightningVolley({
	color,
	rest,
	count = 3,
	warnTime = 800,
}: {
	color: number;
	rest: Creator;
	count?: number;
	warnTime?: number;
}): Creator {
	const bolts = Array.from({ length: count - 1 }, () =>
		act(LightningBolt, { radius: 18, warnTime, color })
	);
	return seq(
		act(Telegraph, { duration: 600, squash: -0.2, charge: color }),
		...bolts,
		act(LightningBolt, { radius: 40, warnTime: warnTime - 100, color }),
		rest
	);
}

/**
 * Charge up, show where each beam will go (at these angles in degrees away
 * from the player), then fire there. The beams freeze water they cross and
 * pass through walls.
 */
export function iceBeams({
	angleOffsets,
	color,
}: {
	angleOffsets: number[];
	color: number;
}): Creator {
	const targets: Array<Point | undefined> = [];
	return seq(
		act(PowerUp),
		parallel(
			...angleOffsets.map((angleOffset, index) =>
				act(LaserSight, {
					isHidden: false,
					fromCenter: true,
					color,
					postAttackTime: 700,
					angleOffset,
					onTarget: (aimedAt) => {
						targets[index] = aimedAt;
					},
				})
			)
		),
		// Fire where the lasers aimed.
		parallel(
			...angleOffsets.map((_, index) =>
				act(IceBeam, 150, { targetPosition: () => targets[index] })
			)
		)
	);
}

/**
 * Fans of fire, one after another (each is a list of angles in degrees away
 * from the player). Alternating the gaps makes the player weave between them.
 */
export function fireFans({
	fans,
	color,
	rest,
}: {
	fans: number[][];
	color: number;
	rest: Creator;
}): Creator {
	return seq(
		act(Telegraph, { duration: 700, squash: 0.15, flashColor: color }),
		...fans.map((spread) =>
			act(RangedFireBall, {
				speed: 100,
				count: 1,
				postAttackTime: 450,
				spread,
			})
		),
		rest
	);
}

/**
 * Seeds pop out of the boss and chase the player, stop and flash, then dash.
 * Knocking one back into the boss with the sword runs `onReflect` (eg: a long
 * rest); otherwise `otherwise` runs, if set.
 */
export function seedVolley({
	count,
	delayBetweenSeeds,
	speed,
	color,
	onReflect,
	otherwise,
}: {
	count: number;
	delayBetweenSeeds: number;
	speed: number;
	color: number;
	onReflect: Creator;
	otherwise?: Creator;
}): Creator {
	let wasReflected = false;
	const afterVolley = sel(
		seq(
			check(() => wasReflected),
			onReflect
		),
		otherwise ?? run(() => {})
	);
	return seq(
		act(Telegraph, {
			duration: 700,
			squash: 0.15,
			flashColor: color,
			sound: "plant",
		}),
		run(() => {
			wasReflected = false;
		}),
		act(SeedVolley, {
			count,
			delayBetweenSeeds,
			speed,
			onReflectHit: () => {
				wasReflected = true;
			},
		}),
		afterVolley
	);
}

/**
 * Dash at the player `count` times, crouching before each so the player can
 * sidestep. The first crouch is usually a little longer. `target` decides
 * where each dash ends (eg: a little past the player so it goes through
 * them). Fails if a dash fails.
 */
export function dashesThroughPlayer({
	count,
	firstCrouch,
	crouch,
	speed,
	flashColor,
	target,
}: {
	count: number;
	firstCrouch: number;
	crouch: number;
	speed: number;
	flashColor: number;
	target: () => Point | undefined;
}): Creator {
	const dash = (crouchTime: number) =>
		seq(
			act(Telegraph, { duration: crouchTime, squash: 0.2, flashColor }),
			act(DashTowardPlayer, {
				speed,
				postAttackTime: 1500,
				finishOnArrival: true,
				targetPosition: target,
			})
		);
	return seq(
		dash(firstCrouch),
		...Array.from({ length: count - 1 }, () => dash(crouch))
	);
}
