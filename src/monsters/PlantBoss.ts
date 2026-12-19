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
	SeekingVine,
	SpawnEnemies,
	TeleportToPlatform,
} from "../lib/behaviors";
import { act, loop, once, repeat, run, seq, tree } from "../lib/behaviorTree";
import { Flower } from "./Flower";
import { BaseMonster } from "./BaseMonster";
import { getMap, getActiveRoom } from "../lib/components";

const vineSpeed = 90;

export class PlantBoss extends BaseMonster {
	hitPoints: number = 64;
	isBoss = true;
	primaryColor = 0x97a21a;
	enemyManager: EnemyManager;
	currentSide: "left" | "right" = "left";
	monsters: BaseMonster[] = [];
	#previousFlowerTiles: Phaser.Tilemaps.Tile[] = [];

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
				repeat(3, act(SeekingVine, vineSpeed, 550)),
				run(() => {
					this.monsters.forEach((monster) => monster.silentKill());
					this.monsters = [];
					this.currentSide = this.currentSide === "left" ? "right" : "left";
				}),
				act(TeleportToPlatform, 2000),
				repeat(2, act(Poof, { particleLifeSpan: 1500 })),
				run(() => {
					this.#previousFlowerTiles = [];
				}),
				act(SpawnEnemies, {
					enemiesToSpawn: 6,
					// We will handle the max ourselves so we set it really high (we
					// could probably use spawnedEnemyCount directly instead).
					maxSpawnedEnemies: 1000,
					createMonster: () => this.#createFlower(),
				}),
				act(RandomlyWalk, {
					speed: 75,
					minWalkTime: 500,
					maxWalkTime: 3000,
				})
			)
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
		const monster = new Flower(this.scene, this.enemyManager, x, y);
		this.monsters.push(monster);
		return monster;
	}
}
