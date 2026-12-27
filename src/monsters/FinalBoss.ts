import {
	DataKeys,
	Events,
	isDynamicSprite,
	isTileWithPropertiesObject,
} from "../lib/shared";
import { BlackOrb } from "./BlackOrb";
import { EnemyManager } from "../lib/EnemyManager";
import {
	WaitForActive,
	Roar,
	BlackOrbAttack,
	SummonCircle,
	TeleportToPlatform,
	RangedFireBall,
	IceBeam,
	SeedVolley,
	DashTowardPlayer,
	Shockwave,
	ThrowRocks,
	Telegraph,
	Tired,
	PowerUp,
	LaserSight,
	LightningBolt,
} from "../lib/behaviors";
import {
	type Creator,
	act,
	check,
	loop,
	loopWhile,
	once,
	parallel,
	random,
	repeat,
	run,
	sel,
	seq,
	tree,
	until,
	wait,
} from "../lib/behaviorTree";
import { getActiveRoom, getMap, getPlayerOrThrow } from "../lib/components";
import { BaseMonster } from "./BaseMonster";

// The orbs sit in fixed slots around the boss so the others don't jump when
// one is fired at the player.
const orbSlots = 6;
const orbRadius = 40;
const orbSpinDegreesPerSecond = 90;
const enragedOrbSpinDegreesPerSecond = 150;

// The ring bursts if the player destroys it from within this distance.
const orbBurstTriggerDistance = 96;

// How long the boss rests after most attacks.
const restTime = 2000;

// Phase 2 (the siege) starts at this much health and ends once the boss has
// been driven out of every walled-off quadrant.
const phaseTwoHealthRatio = 0.7;

// During the siege the boss stays in a quadrant until it takes this much
// damage there.
const siegeDamage = 15;

// How long the boss rests each time the player reaches its quadrant, and how
// long it waits between barrages so the player can get there.
const siegeRestTime = 3000;
const siegePauseTime = 1500;

// In phase 3 the boss sometimes goes back to a quadrant for one barrage, and
// rests this long if the player gets in before it leaves.
const retreatRestTime = 2000;

// While drifting, the boss stops about this far from the player.
const driftStopDistance = 40;

// Echo attacks teleport the boss to a platform on the open floor, preferably
// at least this far from the player.
const teleportMinDistance = 80;

// When the boss goes to a walled-off quadrant it prefers one at least this
// far from the player.
const retreatMinDistance = 120;

// Platforms closer than this to the boss are the one it's on.
const platformSize = 32;

// Hitting the boss this many times within `counterWindow` ms, except while it
// rests, makes it blast the area around it.
const counterHits = 3;
const counterWindow = 2500;

// How far past the player each dash goes, and how far a dash can go at most,
// so backing away is enough to be safe.
const dashOvershoot = 24;
const maxDashLength = 96;

const fireColor = 0xff8a00;
const iceColor = 0xa8e8ff;
const seedColor = 0x7dff5a;
const stormColor = 0xfff27a;

/**
 * A walled-off part of the room: its floor tiles (as "x,y" keys) and the
 * platform the boss teleports to.
 */
interface Quadrant {
	tiles: Set<string>;
	platform: { x: number; y: number };
}

const tileKey = (x: number, y: number) => `${x},${y}`;

export class FinalBoss extends BaseMonster {
	hitPoints: number = 250;
	enemyManager: EnemyManager;
	primaryColor = 0xb80000;
	isBoss = true;

	constructor(
		scene: Phaser.Scene,
		enemyManager: EnemyManager,
		x: number,
		y: number
	) {
		super(scene, enemyManager, x, y, "final-boss-atlas", "idle2-0.png");

		if (!this.body) {
			throw new Error("Could not create monster");
		}

		// Cover the cloaked figure from its head down, but not the scythe.
		this.setSize(19, 46);
		this.setOffset(3, 12);
		this.setOrigin(0.5, 0.75);
		this.data.set(DataKeys.Freezable, false);
		// The boss floats, so it shouldn't fall into holes (like it floats over
		// lava).
		this.data.set(DataKeys.Flying, true);
		this.enemyManager = enemyManager;
		this.#spawnPosition = { x, y };
		this.once(Events.MonsterDying, () => {
			this.#counter?.cleanUp();
		});
	}

	#orbAngle = 0;
	#orbSpinDegreesPerSecond = orbSpinDegreesPerSecond;
	#wasHitBySeed = false;
	#spawnPosition: { x: number; y: number };
	#openFloor: Phaser.Tilemaps.Tile[] | undefined;
	#isResting = false;
	#recentHits: number[] = [];
	#counter: Shockwave | undefined;
	#quadrants: Quadrant[] | undefined;
	#siegedQuadrants = new Set<Quadrant>();
	#siegeQuadrant: Quadrant | undefined;
	#siegeStartHitPoints = 0;

	getInitialState() {
		return "main";
	}

	initSprites() {
		this.anims.create({
			key: "roar",
			frames: this.anims.generateFrameNames("final-boss-atlas", {
				prefix: "idle2-",
				suffix: ".png",
				end: 7,
			}),
			frameRate: 10,
			repeat: 4,
		});

		this.anims.create({
			key: "left",
			frames: this.anims.generateFrameNames("final-boss-atlas", {
				prefix: "idle2-",
				suffix: ".png",
				end: 7,
			}),
			frameRate: 10,
			repeat: -1,
		});
		this.anims.create({
			key: "right",
			frames: this.anims.generateFrameNames("final-boss-atlas", {
				prefix: "idle2-",
				suffix: ".png",
				end: 7,
			}),
			frameRate: 10,
			repeat: -1,
		});
		this.anims.create({
			key: "up",
			frames: this.anims.generateFrameNames("final-boss-atlas", {
				prefix: "idle2-",
				suffix: ".png",
				end: 7,
			}),
			frameRate: 10,
			repeat: -1,
		});
		this.anims.create({
			key: "down",
			frames: this.anims.generateFrameNames("final-boss-atlas", {
				prefix: "idle2-",
				suffix: ".png",
				end: 7,
			}),
			frameRate: 10,
			repeat: -1,
		});
	}

	doesCollideWithTile(
		tile: Phaser.Tilemaps.Tile | Phaser.Types.Physics.Arcade.GameObjectWithBody
	): boolean {
		if (!isTileWithPropertiesObject(tile)) {
			return true;
		}
		if (tile.properties.isLava) {
			return false;
		}
		return true;
	}

	constructNewBehaviorFor(state: string) {
		return tree(
			state,
			loop(
				once(
					"intro",
					seq(
						act(WaitForActive, { distance: 80, invulnerable: true }),
						act(Roar)
					)
				),
				sel(
					seq(
						check(() => this.#isSiegeOver()),
						once("enrage", this.#createEnrage()),
						this.#createPhaseThreeCycle()
					),
					seq(
						check(() => this.getHealthRatio() <= phaseTwoHealthRatio),
						once("siege", act(Roar)),
						this.#createSiege()
					),
					this.#createPhaseOneCycle()
				)
			)
		);
	}

	#createPhaseOneCycle(): Creator {
		return seq(
			this.#createSummonOrbs(),
			this.#createDrift(),
			this.#createOrbVolley(),
			random(
				{},
				this.#createDash(),
				{ weight: 2, creator: this.#createTeleportAttack() },
				this.#createFireFans()
			)
		);
	}

	/**
	 * After the siege the boss comes back to the open floor and the orbs spin
	 * faster from now on.
	 */
	#createEnrage(): Creator {
		return seq(
			act(TeleportToPlatform, 300, {
				targetPosition: () => this.#getTeleportTarget(),
			}),
			act(Roar),
			run(() => {
				this.#orbSpinDegreesPerSecond = enragedOrbSpinDegreesPerSecond;
			}),
			wait(300)
		);
	}

	/**
	 * Phase 2: the boss holes up in one walled-off quadrant after another and
	 * attacks from range until the player gets in and deals enough damage.
	 * Each quadrant needs a different power to reach.
	 */
	#isSiegeOver(): boolean {
		return (
			this.getHealthRatio() <= phaseTwoHealthRatio &&
			this.#siegedQuadrants.size >= this.#getQuadrants().length
		);
	}

	/**
	 * One visit to a quadrant. While the player is outside, the boss fires a
	 * barrage (a different one each visit) with pauses so the player can make
	 * their way in. Once they're in, it rests so they can attack, and blasts
	 * them away if they haven't done enough damage by the end. Hits during the
	 * siege never trigger the counter blast.
	 */
	#createSiege(): Creator {
		const barrages = [
			this.#createSiegeOrbs(),
			this.#createSiegeRocks(),
			this.#createSiegeLightning(),
			this.#createSiegeIceBeams(),
		];
		return seq(
			run(() => {
				this.#siegeQuadrant = this.#getNextSiegeQuadrant();
			}),
			act(Telegraph, {
				duration: 600,
				shake: 1,
				flashColor: 0xffffff,
				sound: "holy",
			}),
			act(TeleportToPlatform, 300, {
				targetPosition: () =>
					this.#siegeQuadrant
						? this.#toSpritePosition(this.#siegeQuadrant.platform)
						: undefined,
			}),
			run(() => {
				this.#siegeStartHitPoints = this.hitPoints;
			}),
			sel(
				loopWhile(
					() => !this.#isSiegeVisitOver(),
					sel(
						seq(
							check(() => this.#isPlayerInSiegeQuadrant()),
							this.#createSiegeRest()
						),
						...barrages.map((barrage, index) =>
							seq(
								check(
									() => this.#siegedQuadrants.size % barrages.length === index
								),
								barrage
							)
						)
					)
				),
				// The visit can end in the middle of a barrage (eg: if the player
				// does damage from outside), which stops the loop with a failure.
				run(() => {})
			),
			this.#createBlast(),
			run(() => {
				if (this.#siegeQuadrant) {
					this.#siegedQuadrants.add(this.#siegeQuadrant);
				}
				this.#siegeQuadrant = undefined;
			})
		);
	}

	#isSiegeVisitOver(): boolean {
		return this.#siegeStartHitPoints - this.hitPoints >= siegeDamage;
	}

	/**
	 * Flinch when the player arrives, then rest. The rest ends as soon as the
	 * boss has taken enough damage; otherwise it blasts the player at the end.
	 */
	#createSiegeRest(): Creator {
		return seq(
			act(Telegraph, { duration: 300, flashColor: 0xffffff }),
			until(
				() => this.#isSiegeVisitOver(),
				act(Tired, {
					duration: siegeRestTime,
					pushable: false,
					statusIcon: 0,
				})
			),
			sel(
				check(() => this.#isSiegeVisitOver()),
				this.#createBlast()
			)
		);
	}

	/**
	 * Run the step only while the player is outside the boss's quadrant, so a
	 * barrage stops between shots once they get in.
	 */
	#whilePlayerOutside(creator: Creator): Creator {
		return seq(
			check(() => !this.#isPlayerInSiegeQuadrant()),
			creator
		);
	}

	#createSiegePause(): Creator {
		const step = 100;
		return repeat(siegePauseTime / step, this.#whilePlayerOutside(wait(step)));
	}

	/**
	 * The orbs fly through walls, so they reach the player anywhere.
	 */
	#createSiegeOrbs(): Creator {
		return seq(
			this.#whilePlayerOutside(
				sel(
					check(() => this.#hasOrbs()),
					this.#createSummonOrbs()
				)
			),
			...Array.from({ length: orbSlots }, () =>
				this.#whilePlayerOutside(act(BlackOrbAttack, 180, 800))
			),
			this.#createSiegePause()
		);
	}

	/**
	 * Rocks fall where the player is standing.
	 */
	#createSiegeRocks(): Creator {
		return seq(
			this.#whilePlayerOutside(
				act(Telegraph, { duration: 700, shake: 1, dust: true })
			),
			this.#whilePlayerOutside(
				act(ThrowRocks, {
					speed: 500,
					rockCount: 3,
					delayBeforeEnd: 600,
					delayBetweenRocks: 700,
				})
			),
			this.#createSiegePause()
		);
	}

	/**
	 * Lightning strikes where the player is standing, the last one bigger.
	 */
	#createSiegeLightning(): Creator {
		return seq(
			this.#whilePlayerOutside(
				act(Telegraph, {
					duration: 600,
					squash: -0.2,
					charge: stormColor,
				})
			),
			...Array.from({ length: 2 }, () =>
				this.#whilePlayerOutside(
					act(LightningBolt, { radius: 18, warnTime: 900, color: stormColor })
				)
			),
			this.#whilePlayerOutside(
				act(LightningBolt, { radius: 40, warnTime: 800, color: stormColor })
			),
			this.#createSiegePause()
		);
	}

	/**
	 * IceBoss's fan of three beams, which pass through walls.
	 */
	#createSiegeIceBeams(): Creator {
		return seq(
			this.#whilePlayerOutside(this.#createIceBeamShot([-25, 0, 25])),
			this.#createSiegePause()
		);
	}

	/**
	 * Phase 3: every attack from phase 1, harder and in a random order (never
	 * the same twice in a row) with shorter gaps, plus a quick retreat to a
	 * quadrant like in the siege. Orbs are only
	 * summoned when the ring is empty since the volley no longer happens
	 * every time.
	 */
	#createPhaseThreeCycle(): Creator {
		return seq(
			sel(
				check(() => this.#hasOrbs()),
				this.#createSummonOrbs()
			),
			this.#createDrift(800),
			random(
				{ avoidRepeatKey: "final-phase-three-attack" },
				{
					weight: 2,
					creator: this.#createOrbVolley({
						speed: 240,
						delay: 450,
						restTime: 1500,
					}),
				},
				{
					weight: 2,
					creator: this.#createDash({
						count: 4,
						firstCrouch: 700,
						crouch: 550,
					}),
				},
				this.#createFireFans([
					[-40, -20, 0, 20, 40],
					[-30, -10, 10, 30],
					[-40, -20, 0, 20, 40],
					[-30, -10, 10, 30],
				]),
				{
					weight: 2,
					creator: this.#createTeleportAttack({ phaseThree: true }),
				},
				this.#createRetreat()
			)
		);
	}

	/**
	 * A short version of a siege visit: the boss teleports into a quadrant
	 * and fires one of the siege barrages. If the player gets in, it rests
	 * briefly. Either way it then teleports back to the open floor, so the
	 * player is never stuck chasing it.
	 */
	#createRetreat(): Creator {
		return seq(
			act(Telegraph, {
				duration: 600,
				shake: 1,
				flashColor: 0xffffff,
				sound: "holy",
			}),
			run(() => {
				this.#siegeQuadrant = this.#pickFarFromPlayer(this.#getQuadrants());
			}),
			act(TeleportToPlatform, 300, {
				targetPosition: () =>
					this.#siegeQuadrant
						? this.#toSpritePosition(this.#siegeQuadrant.platform)
						: undefined,
			}),
			random(
				{ avoidRepeatKey: "final-retreat-barrage" },
				// Each barrage stops early when the player gets in, which counts as
				// done so another one isn't tried.
				...[
					this.#createSiegeOrbs(),
					this.#createSiegeRocks(),
					this.#createSiegeLightning(),
					this.#createSiegeIceBeams(),
				].map((barrage) =>
					sel(
						barrage,
						run(() => {})
					)
				)
			),
			sel(
				seq(
					check(() => this.#isPlayerInSiegeQuadrant()),
					act(Telegraph, { duration: 300, flashColor: 0xffffff }),
					this.#rest(retreatRestTime)
				),
				run(() => {})
			),
			run(() => {
				this.#siegeQuadrant = undefined;
			}),
			act(TeleportToPlatform, 300, {
				targetPosition: () => this.#getTeleportTarget(),
			})
		);
	}

	/**
	 * True if there are orbs in the ring that haven't been fired.
	 */
	#hasOrbs(): boolean {
		const orbs: Phaser.GameObjects.Sprite[] | undefined =
			this.data.get("SummonCircle")?.effects;
		return Array.isArray(orbs) && orbs.some((orb) => orb.active);
	}

	#createSummonOrbs(): Creator {
		return act(SummonCircle, {
			delayBetweenSpawns: 200,
			createMonster: () => {
				if (!this.body) {
					throw new Error("monster is invalid");
				}
				return new BlackOrb(
					this.scene,
					this.enemyManager,
					this.body.center.x,
					this.body.center.y
				);
			},
		});
	}

	/**
	 * Fire the orbs at the player one at a time. If the player destroys the
	 * ones that are left from up close, the boss blasts everything near it
	 * instead, so picking orbs off is risky.
	 */
	#createOrbVolley({
		speed = 210,
		delay = 700,
		restTime = 1800,
	}: { speed?: number; delay?: number; restTime?: number } = {}): Creator {
		const orb = sel(
			seq(
				check(() => this.#isOrbRingBroken() && this.#isPlayerNear()),
				this.#createOrbBurst()
			),
			act(BlackOrbAttack, speed, delay)
		);
		return seq(
			...Array.from({ length: orbSlots }, () => orb),
			this.#rest(restTime)
		);
	}

	/**
	 * True if there are orbs left to fire but the player destroyed them all.
	 */
	#isOrbRingBroken(): boolean {
		const orbs: Phaser.GameObjects.Sprite[] | undefined =
			this.data.get("SummonCircle")?.effects;
		return (
			Array.isArray(orbs) && orbs.length > 0 && orbs.every((orb) => !orb.active)
		);
	}

	/**
	 * Orbs can be destroyed in other ways, so only blame the player if they
	 * are close enough to have done it (and to be caught by the burst).
	 */
	#isPlayerNear(): boolean {
		if (!this.body) {
			return false;
		}
		return (
			Phaser.Math.Distance.BetweenPoints(
				this.body.center,
				getPlayerOrThrow().body.center
			) <= orbBurstTriggerDistance
		);
	}

	#createOrbBurst(): Creator {
		return seq(
			run(() => {
				// There's nothing left to fire, so the rest of the volley is skipped.
				this.data.set("SummonCircle", { effects: [] });
			}),
			this.#createBlast()
		);
	}

	/**
	 * Blast everything near the boss after a warning.
	 */
	#createBlast(): Creator {
		const warnTime = 1000;
		return seq(
			parallel(
				act(Telegraph, {
					duration: warnTime,
					squash: 0.2,
					shake: 1,
					flashColor: this.primaryColor,
				}),
				act(Shockwave, {
					radius: 64,
					duration: 350,
					color: this.primaryColor,
					warnTime,
				})
			),
			wait(400)
		);
	}

	/**
	 * SpiritBoss's dash: flash, then dash through the player three times,
	 * crouching briefly before each so the player can sidestep. Afterward the
	 * boss needs to rest.
	 */
	#createDash({
		count = 3,
		firstCrouch = 800,
		crouch = 650,
	}: { count?: number; firstCrouch?: number; crouch?: number } = {}): Creator {
		const dash = (crouch: number) =>
			seq(
				act(Telegraph, {
					duration: crouch,
					squash: 0.2,
					flashColor: this.primaryColor,
				}),
				act(DashTowardPlayer, {
					speed: 220,
					postAttackTime: 1500,
					finishOnArrival: true,
					targetPosition: () => this.#getDashTarget(),
				})
			);
		return seq(
			act(Telegraph, {
				duration: 700,
				shake: 1,
				flashColor: 0xffffff,
				sound: "holy",
			}),
			dash(firstCrouch),
			...Array.from({ length: count - 1 }, () => dash(crouch)),
			this.#rest()
		);
	}

	/**
	 * A little past the player, so the dash goes through them, unless they
	 * are far enough away to be out of reach. Walls stop the dash early.
	 */
	#getDashTarget(): { x: number; y: number } {
		const target = getPlayerOrThrow().body.center;
		if (!this.body) {
			return target;
		}
		const start = this.body.center;
		const distance = Phaser.Math.Distance.BetweenPoints(start, target);
		if (distance < 1) {
			return target;
		}
		const along = Math.min(distance + dashOvershoot, maxDashLength) / distance;
		return {
			x: start.x + (target.x - start.x) * along,
			y: start.y + (target.y - start.y) * along,
		};
	}

	/**
	 * Fans of fire like FireBoss's breath. The gaps alternate so the player has
	 * to weave between them. Unlike the orbs, these aren't aimed.
	 */
	#createFireFans(
		fans: number[][] = [
			[-40, -20, 0, 20, 40],
			[-30, -10, 10, 30],
			[-40, -20, 0, 20, 40],
		]
	): Creator {
		return seq(
			act(Telegraph, { duration: 700, squash: 0.15, flashColor: fireColor }),
			...fans.map((spread) =>
				act(RangedFireBall, {
					speed: 100,
					count: 1,
					postAttackTime: 450,
					spread,
				})
			),
			this.#rest()
		);
	}

	/**
	 * Teleport to a platform in the center and use another boss's attack. In
	 * phase 3 the ice beam becomes IceBoss's fan of three beams and the
	 * lightning strikes more often, like CloudBoss's phase 2.
	 */
	#createTeleportAttack({
		phaseThree = false,
	}: { phaseThree?: boolean } = {}): Creator {
		return seq(
			act(TeleportToPlatform, 300, {
				targetPosition: () => this.#getTeleportTarget(),
			}),
			random(
				{},
				this.#createSeedVolley(),
				this.#createIceBeam(phaseThree ? [-25, 0, 25] : [0]),
				phaseThree
					? this.#createLightningVolley(5, 650)
					: this.#createLightningVolley(),
				seq(
					act(Telegraph, { duration: 700, shake: 1, dust: true }),
					act(ThrowRocks, {
						speed: 500,
						rockCount: 4,
						delayBeforeEnd: 600,
						delayBetweenRocks: 500,
					}),
					this.#rest()
				)
			)
		);
	}

	/**
	 * CloudBoss's lightning: strikes land where the player is standing, the
	 * last one bigger.
	 */
	#createLightningVolley(count = 3, warnTime = 800): Creator {
		const bolts = Array.from({ length: count - 1 }, () =>
			act(LightningBolt, { radius: 18, warnTime, color: stormColor })
		);
		return seq(
			act(Telegraph, {
				duration: 600,
				squash: -0.2,
				charge: stormColor,
			}),
			...bolts,
			act(LightningBolt, {
				radius: 40,
				warnTime: warnTime - 100,
				color: stormColor,
			}),
			this.#rest()
		);
	}

	/**
	 * PlantBoss's seeds: they chase the player, stop and flash, then dash.
	 * Knocking one back into the boss with the sword makes it rest longer.
	 */
	#createSeedVolley(): Creator {
		return seq(
			act(Telegraph, {
				duration: 700,
				squash: 0.15,
				flashColor: seedColor,
				sound: "plant",
			}),
			run(() => {
				this.#wasHitBySeed = false;
			}),
			act(SeedVolley, {
				count: 3,
				delayBetweenSeeds: 550,
				speed: 55,
				onReflectHit: () => {
					this.#wasHitBySeed = true;
				},
			}),
			sel(
				seq(
					check(() => this.#wasHitBySeed),
					this.#rest(3000)
				),
				this.#rest()
			)
		);
	}

	/**
	 * IceBoss's beam: charge up, show where each beam will go (at these angles
	 * in degrees away from the player), then fire there.
	 */
	#createIceBeam(angleOffsets: number[]): Creator {
		return seq(this.#createIceBeamShot(angleOffsets), this.#rest());
	}

	#createIceBeamShot(angleOffsets: number[]): Creator {
		const targets: Array<{ x: number; y: number } | undefined> = [];
		return seq(
			act(PowerUp),
			parallel(
				...angleOffsets.map((angleOffset, index) =>
					act(LaserSight, {
						isHidden: false,
						fromCenter: true,
						color: iceColor,
						postAttackTime: 700,
						angleOffset,
						onTarget: (aimedAt) => {
							targets[index] = aimedAt;
						},
					})
				)
			),
			parallel(
				...angleOffsets.map((_, index) =>
					act(IceBeam, 150, { targetPosition: () => targets[index] })
				)
			)
		);
	}

	/**
	 * Drift slowly toward the player, staying on the open floor, so the
	 * player decides when to close in instead of chasing the boss around.
	 */
	#createDrift(duration = 1500): Creator {
		return act(DashTowardPlayer, {
			speed: 45,
			postAttackTime: duration,
			finishOnArrival: true,
			targetPosition: () => this.#getDriftTarget(),
		});
	}

	/**
	 * Rest so the player can attack. Hits during a rest don't count toward
	 * the counter blast.
	 */
	#rest(duration = restTime): Creator {
		return seq(
			run(() => {
				this.#isResting = true;
			}),
			act(Tired, { duration, pushable: false, statusIcon: 0 }),
			run(() => {
				this.#isResting = false;
				this.#recentHits = [];
			})
		);
	}

	updateAfterHit() {
		if (this.#isResting || this.#siegeQuadrant || this.hitPoints <= 0) {
			return;
		}
		const now = this.scene.time.now;
		this.#recentHits = [
			...this.#recentHits.filter((time) => now - time < counterWindow),
			now,
		];
		if (this.#recentHits.length < counterHits || this.#counter) {
			return;
		}
		// Piling on outside of a rest makes the boss blast the player away.
		this.#recentHits = [];
		this.#counter = new Shockwave("counter", {
			radius: 48,
			duration: 300,
			warnTime: 500,
			color: this.primaryColor,
		});
		this.#counter.init(this, () => {
			this.#counter = undefined;
		});
	}

	#getDriftTarget(): { x: number; y: number } | undefined {
		if (!this.body) {
			return undefined;
		}
		const player = getPlayerOrThrow().body.center;
		const start = this.body.center;
		const distance = Phaser.Math.Distance.BetweenPoints(start, player);
		const stopShort = Math.min(driftStopDistance, distance);
		const aim =
			distance < 1
				? player
				: {
						x: player.x - ((player.x - start.x) / distance) * stopShort,
						y: player.y - ((player.y - start.y) / distance) * stopShort,
					};
		return this.#getNearestOpenFloor(aim);
	}

	/**
	 * One of the platforms on the open floor, preferring ones that aren't too
	 * close to the player and never the one the boss is already on. The
	 * position is for the sprite (not its body) since that's what the
	 * teleport moves.
	 */
	#getTeleportTarget(): { x: number; y: number } | undefined {
		if (!this.body) {
			return undefined;
		}
		const player = getPlayerOrThrow().body.center;
		const here = this.body.center;
		const others = this.#getPlatforms(this.#getOpenFloor()).filter(
			(platform) =>
				Phaser.Math.Distance.BetweenPoints(platform, here) > platformSize
		);
		const awayFromPlayer = others.filter(
			(platform) =>
				Phaser.Math.Distance.BetweenPoints(platform, player) >=
				teleportMinDistance
		);
		const platform = Phaser.Utils.Array.GetRandom(
			awayFromPlayer.length > 0 ? awayFromPlayer : others
		);
		return platform ? this.#toSpritePosition(platform) : undefined;
	}

	/**
	 * Where to put the sprite so its body is centered on this point.
	 */
	#toSpritePosition(point: { x: number; y: number }): { x: number; y: number } {
		if (!this.body) {
			return point;
		}
		return {
			x: point.x - (this.body.center.x - this.x),
			y: point.y - (this.body.center.y - this.y),
		};
	}

	/**
	 * A quadrant the boss hasn't been driven out of yet, preferring ones far
	 * from the player.
	 */
	#getNextSiegeQuadrant(): Quadrant | undefined {
		return this.#pickFarFromPlayer(
			this.#getQuadrants().filter(
				(quadrant) => !this.#siegedQuadrants.has(quadrant)
			)
		);
	}

	/**
	 * A random quadrant at least `retreatMinDistance` from the player, or the
	 * farthest one if none are.
	 */
	#pickFarFromPlayer(quadrants: Quadrant[]): Quadrant | undefined {
		const player = getPlayerOrThrow().body.center;
		const distance = (quadrant: Quadrant) =>
			Phaser.Math.Distance.BetweenPoints(quadrant.platform, player);
		const farEnough = quadrants.filter(
			(quadrant) => distance(quadrant) >= retreatMinDistance
		);
		if (farEnough.length > 0) {
			return Phaser.Utils.Array.GetRandom(farEnough);
		}
		return [...quadrants].sort((a, b) => distance(b) - distance(a))[0];
	}

	#isPlayerInSiegeQuadrant(): boolean {
		if (!this.#siegeQuadrant) {
			return false;
		}
		const map = getMap();
		const player = getPlayerOrThrow().body.center;
		return this.#siegeQuadrant.tiles.has(
			tileKey(
				map.worldToTileX(player.x) ?? -1,
				map.worldToTileY(player.y) ?? -1
			)
		);
	}

	/**
	 * The parts of the room that are walled off from the open floor (by lava,
	 * spirit walls, holes, or crates), each found from a platform inside it.
	 */
	#getQuadrants(): Quadrant[] {
		if (this.#quadrants) {
			return this.#quadrants;
		}
		const map = getMap();
		const room = getActiveRoom();
		if (!room) {
			return [];
		}
		const openFloor = new Set(this.#getOpenFloor());
		const walledOff = (
			map.getTilesWithinWorldXY(
				room.x ?? 0,
				room.y ?? 0,
				room.width ?? 0,
				room.height ?? 0,
				undefined,
				undefined,
				"Background"
			) ?? []
		).filter((tile) => !openFloor.has(tile));
		const quadrants: Quadrant[] = [];
		this.#getPlatforms(walledOff).forEach((platform) => {
			const start = map.getTileAtWorldXY(
				platform.x,
				platform.y,
				false,
				undefined,
				"Background"
			);
			if (
				!start ||
				quadrants.some((quadrant) =>
					quadrant.tiles.has(tileKey(start.x, start.y))
				)
			) {
				return;
			}
			const tiles = this.#getFloorReachableFrom(start);
			if (tiles.length > 0) {
				quadrants.push({
					tiles: new Set(tiles.map((tile) => tileKey(tile.x, tile.y))),
					platform,
				});
			}
		});
		this.#quadrants = quadrants;
		return quadrants;
	}

	/**
	 * The center of each platform among these tiles. Platforms are blocks of
	 * tiles, so each is found by its top-left tile.
	 */
	#getPlatforms(
		tiles: Phaser.Tilemaps.Tile[]
	): Array<{ x: number; y: number }> {
		const isPlatform = (tile: Phaser.Tilemaps.Tile | null | undefined) =>
			Boolean(
				tile && isTileWithPropertiesObject(tile) && tile.properties.isPlatform
			);
		const map = getMap();
		return tiles
			.filter(
				(tile) =>
					isPlatform(tile) &&
					!isPlatform(map.getTileAt(tile.x - 1, tile.y, false, "Background")) &&
					!isPlatform(map.getTileAt(tile.x, tile.y - 1, false, "Background"))
			)
			.map((tile) => {
				let width = 1;
				while (
					isPlatform(map.getTileAt(tile.x + width, tile.y, false, "Background"))
				) {
					width++;
				}
				let height = 1;
				while (
					isPlatform(
						map.getTileAt(tile.x, tile.y + height, false, "Background")
					)
				) {
					height++;
				}
				return {
					x: tile.pixelX + (width * tile.width) / 2,
					y: tile.pixelY + (height * tile.height) / 2,
				};
			});
	}

	#getNearestOpenFloor(point: {
		x: number;
		y: number;
	}): { x: number; y: number } | undefined {
		let nearest: { x: number; y: number } | undefined;
		let nearestDistance = Infinity;
		this.#getOpenFloor().forEach((tile) => {
			const center = { x: tile.getCenterX(), y: tile.getCenterY() };
			const distance = Phaser.Math.Distance.BetweenPoints(center, point);
			if (distance < nearestDistance) {
				nearestDistance = distance;
				nearest = center;
			}
		});
		return nearest;
	}

	/**
	 * The floor the player can reach from where the boss starts without using
	 * any powers. The rest of the room (behind lava, spirit walls, holes, or
	 * crates) is saved for special moments.
	 */
	#getOpenFloor(): Phaser.Tilemaps.Tile[] {
		if (this.#openFloor) {
			return this.#openFloor;
		}
		const start = getMap().getTileAtWorldXY(
			this.#spawnPosition.x,
			this.#spawnPosition.y,
			false,
			undefined,
			"Background"
		);
		if (!start) {
			return [];
		}
		this.#openFloor = this.#getFloorReachableFrom(start);
		return this.#openFloor;
	}

	/**
	 * The floor in this room that can be walked to from this tile without
	 * using any powers.
	 */
	#getFloorReachableFrom(start: Phaser.Tilemaps.Tile): Phaser.Tilemaps.Tile[] {
		const map = getMap();
		const room = getActiveRoom();
		if (!room) {
			return [];
		}
		const left = map.worldToTileX(room.x ?? 0) ?? 0;
		const top = map.worldToTileY(room.y ?? 0) ?? 0;
		const right = map.worldToTileX((room.x ?? 0) + (room.width ?? 0) - 1) ?? 0;
		const bottom =
			map.worldToTileY((room.y ?? 0) + (room.height ?? 0) - 1) ?? 0;
		const tiles: Phaser.Tilemaps.Tile[] = [];
		// Crates can be burned but they come back, so treat them like walls.
		const seen = new Set<string>(
			this.scene.children.list
				.filter(
					(child): child is Phaser.GameObjects.Sprite =>
						child instanceof Phaser.GameObjects.Sprite &&
						child.active &&
						Boolean(child.data?.get("affectedByFireCard"))
				)
				.map(
					(crate) => `${map.worldToTileX(crate.x)},${map.worldToTileY(crate.y)}`
				)
		);
		const queue = [start];
		while (queue.length > 0) {
			const tile = queue.shift();
			if (!tile) {
				break;
			}
			const key = `${tile.x},${tile.y}`;
			if (seen.has(key)) {
				continue;
			}
			seen.add(key);
			if (
				tile.x < left ||
				tile.x > right ||
				tile.y < top ||
				tile.y > bottom ||
				!this.#isOpenFloorAt(tile.x, tile.y)
			) {
				continue;
			}
			tiles.push(tile);
			[
				[1, 0],
				[-1, 0],
				[0, 1],
				[0, -1],
			].forEach(([dx, dy]) => {
				const next = map.getTileAt(
					tile.x + dx,
					tile.y + dy,
					false,
					"Background"
				);
				if (next) {
					queue.push(next);
				}
			});
		}
		return tiles;
	}

	#isOpenFloorAt(x: number, y: number): boolean {
		const map = getMap();
		const background = map.getTileAt(x, y, false, "Background");
		if (!background) {
			return false;
		}
		if (
			isTileWithPropertiesObject(background) &&
			(background.properties.collides ||
				background.properties.isLava ||
				background.properties.isHole)
		) {
			return false;
		}
		return !map.getTileAt(x, y, false, "Stuff")?.collides;
	}

	updateAfterBehavior() {
		const circleData = this.data.get("SummonCircle");
		if (!Array.isArray(circleData?.effects)) {
			return;
		}
		if (!this.body || !isDynamicSprite(this)) {
			throw new Error("Could not update monster");
		}

		// Keep our own angle rather than rotating the orbs from where they are
		// so that they follow the boss while it moves.
		const delta = this.scene.game.loop.delta;
		this.#orbAngle = Phaser.Math.Angle.Wrap(
			this.#orbAngle +
				Phaser.Math.DegToRad(this.#orbSpinDegreesPerSecond) * (delta / 1000)
		);
		const center = this.body.center;
		circleData.effects.forEach(
			(orb: Phaser.GameObjects.Sprite, index: number) => {
				if (!orb.active) {
					return;
				}
				const angle = this.#orbAngle + (index * Math.PI * 2) / orbSlots;
				orb.setPosition(
					center.x + Math.cos(angle) * orbRadius,
					center.y + Math.sin(angle) * orbRadius
				);
			}
		);
	}
}
