import { EnemyManager } from "../lib/EnemyManager";
import {
	WaitForActive,
	Roar,
	SpawnEnemies,
	LeftRightMarch,
	ThrowRocks,
	PowerUp,
	Leap,
	HasClearPath,
	BackAway,
	Telegraph,
	LaserSight,
	DashTowardPlayer,
	ShakeCamera,
	Tired,
	Burrow,
	RockBallRing,
	FollowPlayer,
	Shockwave,
} from "../lib/behaviors";
import {
	type Creator,
	act,
	check,
	cycle,
	loop,
	once,
	parallel,
	random,
	repeat,
	run,
	sel,
	seq,
	tree,
	wait,
} from "../lib/behaviorTree";
import { getPlayerOrThrow } from "../lib/components";
import { DataKeys, Events } from "../lib/shared";
import { BaseMonster } from "./BaseMonster";
import { MountainMonster } from "./MountainMonster";

// Phase two attacks are picked by how far away the player is (center to
// center). Within close range the boss punishes the player for standing next
// to it; beyond it the boss closes the gap.
const closeRange = 64;

// Every landing and charge crash sends out a shockwave this far from the
// boss's center.
const shockwaveRadius = 45;
const shockwaveDuration = 250;

interface ChargeOptions {
	enraged?: boolean;
	quickRecovery?: boolean;
}

export class MountainBoss extends BaseMonster {
	hitPoints: number = 100;
	isBoss = true;
	enemyManager: EnemyManager;
	#isEnraged = false;
	#minions = new Set<BaseMonster>();
	#enragedTint = 0xffa08c;

	constructor(
		scene: Phaser.Scene,
		enemyManager: EnemyManager,
		x: number,
		y: number
	) {
		super(scene, enemyManager, x, y, "bosses1", 48);
		this.enemyManager = enemyManager;

		if (!this.body) {
			throw new Error("Could not create monster");
		}

		this.setSize(this.width * 0.6, this.height * 0.65);
		this.setOffset(this.body.offset.x, this.body.offset.y + 10);
		this.setOrigin(0.5, 0.75);
	}

	getInitialState() {
		return "main";
	}

	initSprites() {
		this.anims.create({
			key: "roar",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 48,
				end: 50,
			}),
			frameRate: 24,
			repeat: 16,
		});
		this.anims.create({
			key: "spawn",
			frames: this.anims.generateFrameNumbers("bosses1", {
				frames: [48, 49, 50, 60, 61, 62, 72, 73, 74, 84, 85, 86],
			}),
			frameRate: 20,
			repeat: 2,
		});
		this.anims.create({
			key: "throwrock",
			frames: this.anims.generateFrameNumbers("bosses1", {
				frames: [60, 61, 62],
			}),
			frameRate: 5,
			yoyo: true,
		});

		this.anims.create({
			key: "left",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 60,
				end: 62,
			}),
			frameRate: 10,
			repeat: -1,
		});
		this.anims.create({
			key: "right",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 72,
				end: 74,
			}),
			frameRate: 10,
			repeat: -1,
		});
		this.anims.create({
			key: "up",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 84,
				end: 86,
			}),
			frameRate: 10,
			repeat: -1,
		});
		this.anims.create({
			key: "down",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 48,
				end: 50,
			}),
			frameRate: 10,
			repeat: -1,
		});
	}

	constructNewBehaviorFor(state: string) {
		return tree(
			state,
			loop(
				once(
					"intro",
					seq(act(WaitForActive, { invulnerable: true }), act(Roar))
				),
				sel(
					seq(
						check(() => this.getHealthRatio() <= 0.5),
						once("enrage", this.#createEnrage()),
						this.#createPhaseTwoCycle()
					),
					this.#createPhaseOneCycle()
				)
			)
		);
	}

	#createMinion(): BaseMonster {
		if (!this.body) {
			throw new Error("monster is invalid");
		}
		const enemy = new MountainMonster(
			this.scene,
			this.enemyManager,
			this.body.center.x,
			this.body.center.y
		);
		enemy.hitPoints = 1;
		this.#minions.add(enemy);
		enemy.once(Events.MonsterDying, () => this.#minions.delete(enemy));
		return enemy;
	}

	#createPhaseOneCycle(): Creator {
		return seq(
			act(SpawnEnemies, {
				enemiesToSpawn: 2,
				maxSpawnedEnemies: 3,
				createMonster: () => this.#createMinion(),
			}),
			act(LeftRightMarch, { speed: 80, pace: true }),
			this.#createPhaseOneAttacks()
		);
	}

	/**
	 * At half health the boss clears the minions, roars, turns red, and brings
	 * down the ceiling around it. From then on it hits harder.
	 */
	#createEnrage(): Creator {
		return seq(
			run(() => {
				this.#minions.forEach((minion) =>
					minion.emit(Events.MonsterKillRequest)
				);
				this.#isEnraged = true;
				this.primaryColor = 0xd9532b;
				this.setTint(this.#enragedTint);
				this.data.set(DataKeys.EnemyTouchDamage, 2);
			}),
			act(Roar),
			// The roar stuns the player so give them a moment to get moving.
			wait(400),
			act(ThrowRocks, {
				speed: 550,
				rockCount: 6,
				delayBeforeEnd: 400,
				delayBetweenRocks: 100,
				aroundMonster: { minRadius: 40, maxRadius: 120 },
			})
		);
	}

	/**
	 * Phase two is a duel: no minions, and attacks picked at random (never
	 * opening with the same one twice in a row) based on where the player is.
	 * The boss walks toward the player first, so backing off buys time to heal
	 * while staying close keeps the pressure on.
	 */
	#createPhaseTwoCycle(): Creator {
		return seq(
			act(FollowPlayer, {
				speed: 60,
				followTime: 1500,
				stopWhenCloseDistance: closeRange,
				walkSound: "enemy-walk",
			}),
			sel(
				seq(
					check(() => this.#isPlayerClose()),
					random(
						{ avoidRepeatKey: "phase-two-close-attack" },
						this.#createStompRing(),
						this.#createStompRockFall()
					)
				),
				random(
					{ avoidRepeatKey: "phase-two-far-attack" },
					this.#createShockwaveLeaps(),
					this.#createDoubleCharge(),
					this.#createBurrowAttack()
				)
			)
		);
	}

	#isPlayerClose(): boolean {
		if (!this.body) {
			return false;
		}
		const player = getPlayerOrThrow();
		return (
			Phaser.Math.Distance.BetweenPoints(
				this.body.center,
				player.body.center
			) <= closeRange
		);
	}

	updateAfterBehavior(): void {
		// Getting hit clears the tint so we put it back.
		if (this.#isEnraged && !this.isTinted) {
			this.setTint(this.#enragedTint);
		}
	}

	/**
	 * Attacks happen in a fixed order so the player can learn them.
	 */
	#createPhaseOneAttacks(): Creator {
		return cycle(
			this.#createRockAttack(),
			this.#createLeapAttack(),
			this.#createChargeAttack()
		);
	}

	/**
	 * Two leaps at the player, each sending out a ring of rocks on landing. The
	 * second ring is rotated to cover the gaps in the first.
	 */
	#createShockwaveLeaps(): Creator {
		const ringSize = 8;
		const leap = (angleOffset: number) =>
			seq(
				act(Telegraph, { duration: 400, squash: 0.15, flashColor: 0xffffff }),
				this.#createLeap({ shakeOnLand: true }),
				act(RockBallRing, {
					count: ringSize,
					speed: 90,
					angleOffset,
					postAttackTime: 800,
					ignoreInteriorWalls: true,
				})
			);
		return seq(leap(0), leap(180 / ringSize));
	}

	/**
	 * Two charges back to back. The first crash only staggers the boss; the
	 * second leaves it tired.
	 */
	#createDoubleCharge(): Creator {
		return seq(
			this.#createChargeAttack({ enraged: true, quickRecovery: true }),
			this.#createChargeAttack({ enraged: true })
		);
	}

	/**
	 * Burrow underground toward the player and erupt with a ring of rocks. The
	 * dust trail and rumbling show where it will come up.
	 */
	#createBurrowAttack(): Creator {
		return seq(
			act(Telegraph, {
				duration: 500,
				shake: 1,
				flashColor: 0x8b5a2b,
				dust: true,
			}),
			act(Burrow, { travelTime: 900, postAttackTime: 700, rumble: true }),
			act(ShakeCamera, { duration: 400 }),
			act(RockBallRing, { count: 10, speed: 80, ignoreInteriorWalls: true }),
			act(Tired, { duration: 1000 })
		);
	}

	/**
	 * A quick in-place stomp (the phase one rock attack's cue). Both close
	 * attacks start with it so it reads as "get away from the boss".
	 */
	#createStomp(): Creator {
		return seq(
			act(Telegraph, { duration: 400, squash: 0.2, flashColor: 0xffffff }),
			this.#createLeap({
				jumpTime: 500,
				jumpHeight: 40,
				shakeOnLand: true,
				inPlace: true,
			})
		);
	}

	#createShockwave(): Creator {
		return act(Shockwave, {
			radius: shockwaveRadius,
			duration: shockwaveDuration,
		});
	}

	/**
	 * Leap and send out a shockwave on landing, so standing right next to the
	 * boss is never safe for long. `pauseAfter` is how long to wait after
	 * landing (including the shockwave) before moving on.
	 */
	#createLeap(
		options: Omit<
			NonNullable<ConstructorParameters<typeof Leap>[1]>,
			"postAttackTime"
		>,
		pauseAfter = 0
	): Creator {
		const landing = seq(act(Leap, options), this.#createShockwave());
		const remainingPause = pauseAfter - shockwaveDuration;
		return remainingPause > 0 ? seq(landing, wait(remainingPause)) : landing;
	}

	/**
	 * Stomp and send out a ring of rocks.
	 */
	#createStompRing(): Creator {
		return seq(
			this.#createStomp(),
			act(RockBallRing, {
				count: 10,
				speed: 90,
				postAttackTime: 600,
				ignoreInteriorWalls: true,
			})
		);
	}

	/**
	 * Stomp and shake rocks loose from the ceiling around the boss. Staying
	 * close to get hits in means dodging the shadows.
	 */
	#createStompRockFall(): Creator {
		return seq(
			this.#createStomp(),
			act(ThrowRocks, {
				speed: 500,
				rockCount: 5,
				delayBeforeEnd: 600,
				delayBetweenRocks: 50,
				animate: false,
				aroundMonster: { minRadius: 32, maxRadius: 56 },
			})
		);
	}

	#createRockAttack(): Creator {
		return seq(
			act(PowerUp, { scale: 3, chargeTime: 800 }),
			this.#createLeap(
				{
					jumpTime: 800,
					jumpHeight: 40,
					shakeOnLand: true,
					inPlace: true,
				},
				800
			),
			act(ThrowRocks, {
				speed: 500,
				rockCount: 4,
				delayBeforeEnd: 1200,
				delayBetweenRocks: 600,
			})
		);
	}

	#createLeapAttack(): Creator {
		return repeat(3, this.#createLeap({ shakeOnLand: true }, 700));
	}

	/**
	 * Charge at the player if there's room to run. If not (eg: a ledge is in
	 * the way), leap toward the player first to get onto open ground, then
	 * charge if there's room from there.
	 */
	#createChargeAttack(options?: ChargeOptions): Creator {
		const chargeIfClear = seq(
			act(HasClearPath, { minDistance: 80 }),
			this.#createCharge(options)
		);
		return sel(
			chargeIfClear,
			seq(
				this.#createLeap({ shakeOnLand: true }, 400),
				sel(chargeIfClear, wait(400))
			)
		);
	}

	/**
	 * Back up, rumble, aim, and charge across the room. If the boss crashes
	 * into a wall it is stunned and tired, giving the player an opening (or,
	 * with `quickRecovery`, only briefly staggered). Enraged charges are
	 * faster and have a shorter wind-up.
	 */
	#createCharge(options?: ChargeOptions): Creator {
		const chargeColor = 0xff3b1f;
		let target: { x: number; y: number } | undefined;
		return seq(
			act(BackAway, { speed: 30, duration: 400 }),
			act(Telegraph, {
				duration: options?.enraged ? 700 : 900,
				shake: 1,
				flashColor: chargeColor,
				dust: true,
			}),
			act(LaserSight, {
				isHidden: false,
				fromCenter: true,
				minLength: 300,
				color: chargeColor,
				postAttackTime: 900,
				onTarget: (aimedAt) => {
					target = aimedAt;
				},
			}),
			sel(
				// Crashed into a wall.
				seq(
					act(DashTowardPlayer, {
						speed: options?.enraged ? 250 : 220,
						postAttackTime: 2000,
						doNotStop: true,
						stopOnWall: true,
						// Charge where the laser aimed.
						targetPosition: () => target,
					}),
					parallel(
						act(ShakeCamera, { duration: 500 }),
						this.#createShockwave()
					),
					options?.quickRecovery ? wait(300) : this.#createCrashRecovery()
				),
				// Never hit a wall.
				wait(600)
			)
		);
	}

	/**
	 * Tired after crashing, while the crash shakes rocks loose from the ceiling
	 * around the boss.
	 */
	#createCrashRecovery(): Creator {
		return parallel(
			act(Tired, { duration: 1400 }),
			act(ThrowRocks, {
				speed: 400,
				rockCount: 2,
				delayBeforeEnd: 200,
				delayBetweenRocks: 300,
				animate: false,
				aroundMonster: { minRadius: 32, maxRadius: 64 },
			})
		);
	}

	playHitSound() {
		this.scene.sound.play("rock-destroy", {
			volume: 0.7,
		});
	}

	playDestroySound() {
		this.scene.sound.play("destroy");
	}
}
