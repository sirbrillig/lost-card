import {
	DataKeys,
	hasXandY,
	hasWidthAndHeight,
	doRectanglesOverlap,
	getTilesInRoom,
} from "../lib/shared";
import { EnemyManager } from "../lib/EnemyManager";
import {
	Poof,
	RandomlyWalk,
	Tired,
	SpawnEnemies,
	TeleportToPlatform,
	VineLash,
} from "../lib/behaviors";
import {
	type Creator,
	act,
	check,
	cycle,
	isPlayerWithin,
	optional,
	random,
	repeat,
	run,
	sel,
	seq,
	tree,
	withAim,
} from "../lib/behaviorTree";
import {
	bossFight,
	enrage,
	eruptions,
	healthBelow,
	seedVolley,
	shockwaveBurst,
} from "../lib/bossBehaviors";
import { Flower } from "./Flower";
import { BaseMonster } from "./BaseMonster";
import { getMap, getActiveRoom } from "../lib/components";

const seedSpeed = 55;

// Seeds are no threat to a player standing next to the boss, so it attacks
// them another way (center to center).
const closeRange = 64;

const thornColor = 0x5aa02c;
const vineColor = 0x7dff5a;

// Confusion lasts much longer elsewhere but in a boss fight it's brutal.
const sporeConfuseTime = 3000;

export class PlantBoss extends BaseMonster {
	hitPoints: number = 140;
	isBoss = true;
	primaryColor = 0x97a21a;
	enemyManager: EnemyManager;
	currentSide: "left" | "right" = "left";
	monsters: BaseMonster[] = [];
	#previousFlowerTiles: Phaser.Tilemaps.Tile[] = [];
	#didCatchPlayer = false;

	constructor(
		scene: Phaser.Scene,
		enemyManager: EnemyManager,
		x: number,
		y: number
	) {
		super(scene, enemyManager, x, y, "bosses1", 0);
		this.enemyManager = enemyManager;

		if (!this.body) {
			throw new Error("Could not create monster");
		}

		this.setSize(this.width * 0.6, this.height * 0.65);
		this.setOffset(this.body.offset.x, this.body.offset.y + 10);
		this.setOrigin(0.5, 0.75);
		this.data.set(DataKeys.Freezable, false);
	}

	getInitialState() {
		return "main";
	}

	initSprites() {
		this.anims.create({
			key: "roar",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 0,
				end: 2,
			}),
			frameRate: 10,
			repeat: 8,
		});

		this.anims.create({
			key: "down",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 0,
				end: 2,
			}),
			frameRate: 10,
			repeat: -1,
		});
		this.anims.create({
			key: "left",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 12,
				end: 14,
			}),
			frameRate: 10,
			repeat: -1,
		});
		this.anims.create({
			key: "right",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 24,
				end: 26,
			}),
			frameRate: 10,
			repeat: -1,
		});
		this.anims.create({
			key: "up",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 36,
				end: 38,
			}),
			frameRate: 10,
			repeat: -1,
		});
	}

	constructNewBehaviorFor(state: string) {
		return tree(
			state,
			bossFight({
				phases: [
					this.#createPhaseOneCycle(),
					{
						name: "enrage",
						when: healthBelow(this, 0.5),
						start: this.#createEnrage(),
						cycle: this.#createPhaseTwoCycle(),
					},
				],
			})
		);
	}

	/**
	 * Attack (thorns up close, seeds from afar), teleport to the other side of
	 * the wall, sometimes summon flowers, and wander.
	 */
	#createPhaseOneCycle(): Creator {
		return seq(
			sel(
				seq(
					check(() => isPlayerWithin(this, closeRange)),
					this.#createThornBurst()
				),
				this.#createSeedVolley(3, 550)
			),
			this.#createTeleport(),
			// Flowers every other time so they don't dominate the fight.
			cycle(
				this.#createSummonFlowers(),
				run(() => {})
			),
			act(RandomlyWalk, {
				speed: 75,
				minWalkTime: 500,
				maxWalkTime: 3000,
			})
		);
	}

	/**
	 * At half health the boss roars and shows off its new roots.
	 */
	#createEnrage(): Creator {
		return enrage(this.#createRootEruption());
	}

	/**
	 * Short walks and attacks picked at random (never the same one twice in a
	 * row) based on where the player is, then teleport to the other side.
	 */
	#createPhaseTwoCycle(): Creator {
		return seq(
			act(RandomlyWalk, { speed: 85, minWalkTime: 500, maxWalkTime: 1200 }),
			sel(
				seq(
					check(() => isPlayerWithin(this, closeRange)),
					this.#createThornBurst({ warnTime: 700, radius: 56 })
				),
				random(
					{ avoidRepeatKey: "plant-phase-two-far-attack" },
					this.#createSeedVolley(5, 400),
					this.#createRootEruption(),
					this.#createVineGrapple()
				)
			),
			this.#createTeleport()
		);
	}

	/**
	 * Clear any flowers and teleport to the platform on the other side of the
	 * wall, puffing spores on arrival.
	 */
	#createTeleport(): Creator {
		return seq(
			run(() => {
				this.monsters.forEach((monster) => monster.silentKill());
				this.monsters = [];
				this.currentSide = this.currentSide === "left" ? "right" : "left";
			}),
			act(TeleportToPlatform, 2000),
			repeat(
				2,
				act(Poof, { particleLifeSpan: 1500, confuseTime: sporeConfuseTime })
			)
		);
	}

	/**
	 * The boss shakes and thorns burst out of the ground around it. The warning
	 * outlines exactly how far they reach.
	 */
	#createThornBurst({
		warnTime = 900,
		radius = 48,
	}: { warnTime?: number; radius?: number } = {}): Creator {
		return shockwaveBurst({
			warnTime,
			radius,
			duration: 300,
			color: thornColor,
			telegraph: { shake: 1, dust: true, flashColor: 0xffffff },
			recovery: 600,
		});
	}

	/**
	 * Roots tunnel toward the player, under the wall, marking where thorns will
	 * burst. Two more lines follow, each aimed at wherever the player went.
	 */
	#createRootEruption(): Creator {
		return eruptions({ color: thornColor });
	}

	/**
	 * The boss aims a vine at the player, then lashes it out. If it catches
	 * them, it drags them over the wall to its side and thorns burst around it
	 * (with the usual warning so they can still escape). Either way it rests
	 * afterward so the player can hit it.
	 */
	#createVineGrapple(): Creator {
		return seq(
			withAim({ color: vineColor, postAttackTime: 500 }, (target) =>
				seq(
					run(() => {
						this.#didCatchPlayer = false;
					}),
					act(VineLash, {
						length: 320,
						targetPosition: target,
						onCatch: () => {
							this.#didCatchPlayer = true;
						},
					})
				)
			),
			optional(
				seq(
					check(() => this.#didCatchPlayer),
					this.#createThornBurst()
				)
			),
			act(Tired, { duration: 1500, pushable: false })
		);
	}

	/**
	 * The boss crouches and flashes green, then seeds pop out of it and chase
	 * the player, stop and flash, then dash. Hitting one with the sword sends
	 * it back, and if it lands the boss is stunned long enough for the player
	 * to grapple over and attack.
	 */
	#createSeedVolley(count: number, delayBetweenSeeds: number): Creator {
		return seedVolley({
			count,
			delayBetweenSeeds,
			speed: seedSpeed,
			color: vineColor,
			onReflect: act(Tired, { duration: 2500, pushable: false, statusIcon: 0 }),
		});
	}

	#createSummonFlowers(): Creator {
		return seq(
			run(() => {
				this.#previousFlowerTiles = [];
			}),
			act(SpawnEnemies, {
				enemiesToSpawn: 3,
				// We will handle the max ourselves so we set it really high (we
				// could probably use spawnedEnemyCount directly instead).
				maxSpawnedEnemies: 1000,
				createMonster: () => this.#createFlower(),
			})
		);
	}

	/**
	 * Summon a flower on a random tile on the side opposite the boss.
	 */
	#createFlower(): Flower {
		const map = getMap();
		const activeRoom = getActiveRoom();
		const enemyArea = map.findObject(
			"MetaObjects",
			(obj) =>
				obj.name ===
				(this.currentSide === "left"
					? "PlantBossRightSide"
					: "PlantBossLeftSide")
		);
		if (!enemyArea || !activeRoom) {
			throw new Error("cannot find summon area");
		}
		if (!hasXandY(enemyArea) || !hasWidthAndHeight(enemyArea)) {
			throw new Error("cannot find summon area");
		}
		const tiles = getTilesInRoom(map, activeRoom).filter((tile) =>
			doRectanglesOverlap(
				{
					x: tile.pixelX,
					y: tile.pixelY,
					width: tile.width,
					height: tile.height,
				},
				enemyArea
			)
		);
		if (tiles.length < 1) {
			throw new Error("No tiles in room to summon to");
		}
		let targetTile: Phaser.Tilemaps.Tile;
		do {
			targetTile = tiles[Phaser.Math.Between(0, tiles.length - 1)];
		} while (this.#previousFlowerTiles.includes(targetTile));
		this.#previousFlowerTiles.push(targetTile);
		const x = targetTile.pixelX + targetTile.width / 2;
		const y = targetTile.pixelY + targetTile.height / 2;
		const monster = new Flower(this.scene, this.enemyManager, x, y, {
			// One sword hit.
			hitPoints: 4,
			confuseTime: sporeConfuseTime,
		});
		this.monsters.push(monster);
		return monster;
	}
}
