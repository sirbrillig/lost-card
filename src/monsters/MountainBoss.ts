import { EnemyManager } from "../lib/EnemyManager";
import {
	WaitForActive,
	Roar,
	SpawnEnemies,
	LeftRightMarch,
	ThrowRocks,
	PowerUp,
	Leap,
	Repeat,
	Sequence,
	Selector,
	Once,
	Parallel,
	HasClearPath,
	BackAway,
	Telegraph,
	LaserSight,
	DashTowardPlayer,
	ShakeCamera,
	Tired,
	Wait,
	Check,
	Do,
	RandomSelector,
	Burrow,
	RockBallRing,
} from "../lib/behaviors";
import { DataKeys, Events } from "../lib/shared";
import type { Behavior } from "../lib/Behavior";
import { BaseMonster } from "./BaseMonster";
import { MountainMonster } from "./MountainMonster";

export class MountainBoss extends BaseMonster {
	hitPoints: number = 85;
	isBoss = true;
	enemyManager: EnemyManager;
	#attackCount: number = 0;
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
	}

	constructNewBehaviorFor(state: string) {
		return new Sequence(state, {
			loopIf: () => true,
			creators: [
				() =>
					new Once(state, {
						key: "intro",
						creator: () =>
							new Sequence(state, {
								creators: [
									() => new WaitForActive(state, { invulnerable: true }),
									() => new Roar(state),
								],
							}),
					}),
				() =>
					new Selector(state, {
						creators: [
							() =>
								new Sequence(state, {
									creators: [
										() => new Check(state, () => this.getHealthRatio() <= 0.5),
										() =>
											new Once(state, {
												key: "enrage",
												creator: () => this.#createEnrage(state),
											}),
										() => this.#createPhaseTwoCycle(state),
									],
								}),
							() => this.#createPhaseOneCycle(state),
						],
					}),
			],
		});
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

	#createPhaseOneCycle(state: string): Behavior {
		return new Sequence(state, {
			creators: [
				() =>
					new SpawnEnemies(state, {
						enemiesToSpawn: 2,
						maxSpawnedEnemies: 3,
						createMonster: () => this.#createMinion(),
					}),
				() => new LeftRightMarch(state, { speed: 80 }),
				() => this.#createNextAttack(state),
			],
		});
	}

	/**
	 * At half health the boss clears the minions, roars, turns red, and brings
	 * down the ceiling. From then on it hits harder.
	 */
	#createEnrage(state: string): Behavior {
		return new Sequence(state, {
			creators: [
				() =>
					new Do(state, () => {
						this.#minions.forEach((minion) =>
							minion.emit(Events.MonsterKillRequest)
						);
						this.#isEnraged = true;
						this.primaryColor = 0xd9532b;
						this.setTint(this.#enragedTint);
						this.data.set(DataKeys.EnemyTouchDamage, 2);
					}),
				() => new Roar(state),
				() =>
					new ThrowRocks(state, {
						speed: 400,
						rockCount: 5,
						delayBeforeEnd: 400,
						delayBetweenRocks: 200,
					}),
			],
		});
	}

	/**
	 * Phase two is a duel: no minions, a faster march, and attacks picked at
	 * random (never opening with the same one twice in a row).
	 */
	#createPhaseTwoCycle(state: string): Behavior {
		return new Sequence(state, {
			creators: [
				() =>
					new LeftRightMarch(state, {
						speed: 110,
						minWalkTime: 400,
						maxWalkTime: 1200,
					}),
				() =>
					new RandomSelector(state, {
						avoidRepeatKey: "phase-two-attack",
						choices: [
							{ creator: () => this.#createShockwaveLeaps(state) },
							{ creator: () => this.#createDoubleCharge(state) },
							{ creator: () => this.#createBurrowAttack(state) },
							{ creator: () => this.#createRockRainLeap(state) },
						],
					}),
			],
		});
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
	#createNextAttack(state: string): Behavior {
		const attacks = [
			() => this.#createRockAttack(state),
			() => this.#createLeapAttack(state),
			() => this.#createChargeAttack(state),
		];
		const attack = attacks[this.#attackCount % attacks.length];
		this.#attackCount++;
		return attack();
	}

	/**
	 * Two leaps at the player, each sending out a ring of rocks on landing. The
	 * second ring is rotated to cover the gaps in the first.
	 */
	#createShockwaveLeaps(state: string): Behavior {
		const ringSize = 8;
		const createLeap = (angleOffset: number) =>
			new Sequence(state, {
				creators: [
					() =>
						new Telegraph(state, {
							duration: 400,
							squash: 0.15,
							flashColor: 0xffffff,
						}),
					() => new Leap(state, { shakeOnLand: true }),
					() =>
						new RockBallRing(state, {
							count: ringSize,
							speed: 90,
							angleOffset,
							postAttackTime: 300,
						}),
				],
			});
		return new Sequence(state, {
			creators: [() => createLeap(0), () => createLeap(180 / ringSize)],
		});
	}

	/**
	 * Two charges back to back. The first crash only staggers the boss; the
	 * second leaves it tired.
	 */
	#createDoubleCharge(state: string): Behavior {
		return new Sequence(state, {
			creators: [
				() => this.#createChargeAttack(state, { quickRecovery: true }),
				() => this.#createChargeAttack(state),
			],
		});
	}

	/**
	 * Burrow underground toward the player and erupt with a ring of rocks. The
	 * dust trail and rumbling show where it will come up.
	 */
	#createBurrowAttack(state: string): Behavior {
		return new Sequence(state, {
			creators: [
				() =>
					new Telegraph(state, {
						duration: 500,
						shake: 1,
						flashColor: 0x8b5a2b,
						dust: true,
					}),
				() =>
					new Burrow(state, {
						travelTime: 900,
						postAttackTime: 700,
						rumble: true,
					}),
				() => new ShakeCamera(state, { duration: 400 }),
				() => new RockBallRing(state, { count: 10, speed: 80 }),
				() => new Tired(state, { duration: 1000 }),
			],
		});
	}

	/**
	 * Rocks fall on the player while the boss winds up and leaps at them.
	 */
	#createRockRainLeap(state: string): Behavior {
		return new Parallel(state, {
			creators: [
				() =>
					new ThrowRocks(state, {
						speed: 400,
						rockCount: 4,
						delayBeforeEnd: 200,
						delayBetweenRocks: 350,
						animate: false,
					}),
				() =>
					new Sequence(state, {
						creators: [
							() => new Wait(state, 500),
							() =>
								new Telegraph(state, {
									duration: 400,
									squash: 0.15,
									flashColor: 0xffffff,
								}),
							() => new Leap(state, { shakeOnLand: true, postAttackTime: 300 }),
						],
					}),
			],
		});
	}

	#createRockAttack(state: string): Behavior {
		return new Sequence(state, {
			creators: [
				() => new PowerUp(state, { scale: 3, chargeTime: 800 }),
				() =>
					new Leap(state, {
						jumpTime: 800,
						jumpHeight: 40,
						shakeOnLand: true,
						postAttackTime: 800,
						targetPosition: this.body?.center
							? { x: this.body.center.x, y: this.body.center.y }
							: { x: 0, y: 0 },
					}),
				() =>
					new ThrowRocks(state, {
						speed: 500,
						rockCount: 4,
						delayBeforeEnd: 1200,
						delayBetweenRocks: 600,
					}),
			],
		});
	}

	#createLeapAttack(state: string): Behavior {
		return new Repeat(state, {
			count: 3,
			createBehavior: () => {
				return new Leap(state, {
					shakeOnLand: true,
					postAttackTime: 700,
				});
			},
		});
	}

	/**
	 * Charge at the player if there's room to run. If not (eg: a ledge is in
	 * the way), leap toward the player first to get onto open ground, then
	 * charge if there's room from there.
	 */
	#createChargeAttack(
		state: string,
		options?: { quickRecovery?: boolean }
	): Behavior {
		const chargeIfClear = () =>
			new Sequence(state, {
				creators: [
					() => new HasClearPath(state, { minDistance: 80 }),
					() => this.#createCharge(state, options),
				],
			});
		return new Selector(state, {
			creators: [
				chargeIfClear,
				() =>
					new Sequence(state, {
						creators: [
							() => new Leap(state, { shakeOnLand: true, postAttackTime: 400 }),
							() =>
								new Selector(state, {
									creators: [chargeIfClear, () => new Wait(state, 400)],
								}),
						],
					}),
			],
		});
	}

	/**
	 * Back up, rumble, aim, and charge across the room. If the boss crashes
	 * into a wall it is stunned and tired, giving the player an opening (or,
	 * with `quickRecovery`, only briefly staggered).
	 */
	#createCharge(
		state: string,
		options?: { quickRecovery?: boolean }
	): Behavior {
		const chargeColor = 0xff3b1f;
		let target: { x: number; y: number } | undefined;
		return new Sequence(state, {
			creators: [
				() => new BackAway(state, { speed: 30, duration: 400 }),
				() =>
					new Telegraph(state, {
						duration: this.#isEnraged ? 500 : 700,
						shake: 1,
						flashColor: chargeColor,
						dust: true,
					}),
				() =>
					new LaserSight(state, {
						isHidden: false,
						fromCenter: true,
						minLength: 300,
						color: chargeColor,
						postAttackTime: 750,
						onTarget: (aimedAt) => {
							target = aimedAt;
						},
					}),
				() =>
					new Selector(state, {
						creators: [
							// Crashed into a wall.
							() =>
								new Sequence(state, {
									creators: [
										() =>
											new DashTowardPlayer(state, {
												speed: this.#isEnraged ? 250 : 220,
												postAttackTime: 2000,
												doNotStop: true,
												stopOnWall: true,
												targetPosition: target,
											}),
										() => new ShakeCamera(state, { duration: 500 }),
										() =>
											options?.quickRecovery
												? new Wait(state, 300)
												: this.#createCrashRecovery(state),
									],
								}),
							// Never hit a wall.
							() => new Wait(state, 600),
						],
					}),
			],
		});
	}

	/**
	 * Tired after crashing, while the crash shakes rocks loose from the ceiling.
	 */
	#createCrashRecovery(state: string): Behavior {
		return new Parallel(state, {
			creators: [
				() => new Tired(state, { duration: 1300 }),
				() =>
					new ThrowRocks(state, {
						speed: 400,
						rockCount: 2,
						delayBeforeEnd: 200,
						delayBetweenRocks: 300,
						animate: false,
					}),
			],
		});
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
