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
} from "../lib/behaviors";
import type { Behavior } from "../lib/Behavior";
import { BaseMonster } from "./BaseMonster";
import { MountainMonster } from "./MountainMonster";

export class MountainBoss extends BaseMonster {
	hitPoints: number = 75;
	isBoss = true;
	enemyManager: EnemyManager;
	#attackCount: number = 0;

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
		const createMonster = () => {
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
			return enemy;
		};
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
					new SpawnEnemies(state, {
						enemiesToSpawn: 2,
						maxSpawnedEnemies: 3,
						createMonster,
					}),
				() => new LeftRightMarch(state, { speed: 80 }),
				() => this.#createNextAttack(state),
			],
		});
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
	#createChargeAttack(state: string): Behavior {
		const chargeIfClear = () =>
			new Sequence(state, {
				creators: [
					() => new HasClearPath(state, { minDistance: 80 }),
					() => this.#createCharge(state),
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
	 * into a wall it is stunned and tired, giving the player an opening.
	 */
	#createCharge(state: string): Behavior {
		const chargeColor = 0xff3b1f;
		let target: { x: number; y: number } | undefined;
		return new Sequence(state, {
			creators: [
				() => new BackAway(state, { speed: 30, duration: 400 }),
				() =>
					new Telegraph(state, {
						duration: 700,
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
												speed: 220,
												postAttackTime: 2000,
												doNotStop: true,
												stopOnWall: true,
												targetPosition: target,
											}),
										() => new ShakeCamera(state, { duration: 500 }),
										// The crash shakes rocks loose from the ceiling.
										() =>
											new Parallel(state, {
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
											}),
									],
								}),
							// Never hit a wall.
							() => new Wait(state, 600),
						],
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
