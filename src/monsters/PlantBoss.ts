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
	WaitForActive,
	Roar,
	RandomlyWalk,
	SeedVolley,
	Shockwave,
	Telegraph,
	Tired,
	SpawnEnemies,
	TeleportToPlatform,
} from "../lib/behaviors";
import {
	type Creator,
	act,
	check,
	cycle,
	loop,
	once,
	parallel,
	repeat,
	run,
	sel,
	seq,
	tree,
	wait,
} from "../lib/behaviorTree";
import { Flower } from "./Flower";
import { BaseMonster } from "./BaseMonster";
import { getMap, getActiveRoom, getPlayerOrThrow } from "../lib/components";

const seedSpeed = 55;

// Seeds are no threat to a player standing next to the boss, so it attacks
// them another way (center to center).
const closeRange = 64;

const thornColor = 0x5aa02c;

// Confusion lasts much longer elsewhere but in a boss fight it's brutal.
const sporeConfuseTime = 3000;

export class PlantBoss extends BaseMonster {
	hitPoints: number = 64;
	isBoss = true;
	primaryColor = 0x97a21a;
	enemyManager: EnemyManager;
	currentSide: "left" | "right" = "left";
	monsters: BaseMonster[] = [];
	#previousFlowerTiles: Phaser.Tilemaps.Tile[] = [];
	#wasHitBySeed = false;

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
			loop(
				once(
					"intro",
					seq(act(WaitForActive, { invulnerable: true }), act(Roar))
				),
				sel(
					seq(
						check(() => this.#isPlayerClose()),
						this.#createThornBurst()
					),
					this.#createSeedVolley()
				),
				run(() => {
					this.monsters.forEach((monster) => monster.silentKill());
					this.monsters = [];
					this.currentSide = this.currentSide === "left" ? "right" : "left";
				}),
				act(TeleportToPlatform, 2000),
				repeat(
					2,
					act(Poof, { particleLifeSpan: 1500, confuseTime: sporeConfuseTime })
				),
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

	/**
	 * The boss shakes and thorns burst out of the ground around it. The warning
	 * outlines exactly how far they reach.
	 */
	#createThornBurst(): Creator {
		const warnTime = 900;
		return seq(
			parallel(
				act(Telegraph, {
					duration: warnTime,
					shake: 1,
					dust: true,
					flashColor: 0xffffff,
				}),
				act(Shockwave, {
					radius: 48,
					duration: 300,
					color: thornColor,
					warnTime,
				})
			),
			wait(600)
		);
	}

	/**
	 * The boss crouches and flashes green, then seeds pop out of it and chase
	 * the player, stop and flash, then dash. Hitting one with the sword sends
	 * it back, and if it lands the boss is stunned long enough for the player
	 * to grapple over and attack.
	 */
	#createSeedVolley(): Creator {
		return seq(
			act(Telegraph, {
				duration: 700,
				squash: 0.15,
				flashColor: 0x7dff5a,
				sound: "plant",
			}),
			act(SeedVolley, {
				count: 3,
				delayBetweenSeeds: 550,
				speed: seedSpeed,
				onReflectHit: () => {
					this.#wasHitBySeed = true;
				},
			}),
			sel(
				seq(
					check(() => this.#wasHitBySeed),
					run(() => {
						this.#wasHitBySeed = false;
					}),
					act(Tired, { duration: 2500, pushable: false, statusIcon: 0 })
				),
				run(() => {})
			)
		);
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
