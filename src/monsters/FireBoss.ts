import { DataKeys, isTileWithPropertiesObject } from "../lib/shared";
import { EnemyManager } from "../lib/EnemyManager";
import {
	WaitForActive,
	Roar,
	RandomlyWalk,
	RangedFireBall,
	FireBallRing,
	Leap,
	RootEruption,
	Telegraph,
	Tired,
	WalkPath,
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
	run,
	sel,
	seq,
	tree,
	wait,
} from "../lib/behaviorTree";
import { getActiveRoom, getMap, getPlayerOrThrow } from "../lib/components";
import { BaseMonster } from "./BaseMonster";

const fireColor = 0xff8a00;

// The player's fire power only reaches a few tiles, so a player this close to
// the lava (center to the nearest lava tile) is probably trying to burn the
// boss across it.
const nearLavaRange = 40;

type TilePosition = { x: number; y: number };

export class FireBoss extends BaseMonster {
	hitPoints: number = 110;
	primaryColor = 0xb80000;
	isBoss = true;
	// Where to leap back to after leaping at the player. Leap keeps a reference
	// to this so it is updated in place.
	#homePosition = { x: 0, y: 0 };

	constructor(
		scene: Phaser.Scene,
		enemyManager: EnemyManager,
		x: number,
		y: number
	) {
		super(scene, enemyManager, x, y, "bosses1", 69);

		if (!this.body) {
			throw new Error("Could not create monster");
		}

		this.setSize(this.width * 0.6, this.height * 0.65);
		this.setOffset(this.body.offset.x, this.body.offset.y + 10);
		this.setOrigin(0.5, 0.75);
		this.data.set(DataKeys.Freezable, false);
		this.data.set(DataKeys.EnemyTouchDamage, 1);
	}

	getInitialState() {
		return "main";
	}

	initSprites() {
		this.anims.create({
			key: "roar",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 57,
				end: 59,
			}),
			frameRate: 10,
			repeat: 8,
		});

		this.anims.create({
			key: "left",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 69,
				end: 71,
			}),
			frameRate: 10,
			repeat: -1,
		});
		this.anims.create({
			key: "right",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 81,
				end: 83,
			}),
			frameRate: 10,
			repeat: -1,
		});
		this.anims.create({
			key: "up",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 93,
				end: 95,
			}),
			frameRate: 10,
			repeat: -1,
		});
		this.anims.create({
			key: "down",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 57,
				end: 59,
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

	/**
	 * Attacks happen in a fixed order so the player can learn them.
	 */
	#createPhaseOneCycle(): Creator {
		return seq(
			act(RandomlyWalk, { speed: 60, minWalkTime: 1500, maxWalkTime: 3000 }),
			cycle(
				this.#createBreath(),
				this.#createVolley(),
				this.#createLeapAttack()
			)
		);
	}

	/**
	 * At half health the boss roars and fire erupts toward the player.
	 */
	#createEnrage(): Creator {
		return seq(
			act(Roar),
			// The roar stuns the player so give them a moment to get moving.
			wait(400),
			this.#createEruption()
		);
	}

	/**
	 * Phase two has short walks and attacks picked at random (never the same
	 * one twice in a row) based on where the player is. A player waiting by the
	 * lava to burn the boss mostly gets attacks that reach across it; one who
	 * stays back gets leapt on.
	 */
	#createPhaseTwoCycle(): Creator {
		return seq(
			act(RandomlyWalk, { speed: 70, minWalkTime: 600, maxWalkTime: 1200 }),
			sel(
				seq(
					check(() => this.#isPlayerNearLava()),
					random(
						{ avoidRepeatKey: "fire-phase-two-near-attack" },
						{ weight: 2, creator: this.#createEruption() },
						{ weight: 2, creator: this.#createTripleBreath() },
						// Sometimes leap out anyway so a player camping by the lava
						// still has to move.
						{ weight: 1, creator: this.#createDoubleLeapAttack() }
					)
				),
				random(
					{ avoidRepeatKey: "fire-phase-two-far-attack" },
					this.#createDoubleLeapAttack(),
					this.#createEruption(),
					this.#createVolley()
				)
			)
		);
	}

	#isPlayerNearLava(): boolean {
		const player = getPlayerOrThrow();
		const tiles = getMap().getTilesWithinShape(
			new Phaser.Geom.Circle(
				player.body.center.x,
				player.body.center.y,
				nearLavaRange
			),
			undefined,
			undefined,
			"Background"
		);
		return (tiles ?? []).some(
			(tile) => isTileWithPropertiesObject(tile) && tile.properties.isLava
		);
	}

	/**
	 * Lines of fire burst from the ground toward the player, each aimed at
	 * wherever the player went.
	 */
	#createEruption(): Creator {
		const eruption = act(RootEruption, {
			count: 18,
			color: fireColor,
			appearance: "fire",
		});
		return seq(
			act(Telegraph, {
				duration: 600,
				shake: 1,
				dust: true,
				flashColor: fireColor,
			}),
			parallel(eruption, seq(wait(900), eruption), seq(wait(1800), eruption))
		);
	}

	/**
	 * Walk to the edge of the lava closest to the player and breathe a fan of
	 * fire across it. Afterward the boss catches its breath right at the edge,
	 * close enough for the player to burn it.
	 */
	#createBreath(): Creator {
		return this.#createBreathWith([[-40, -20, 0, 20, 40]], 1300);
	}

	/**
	 * Three fans whose gaps alternate, so the player has to weave between
	 * them, and a shorter rest afterward.
	 */
	#createTripleBreath(): Creator {
		return this.#createBreathWith(
			[
				[-40, -20, 0, 20, 40],
				[-30, -10, 10, 30],
				[-40, -20, 0, 20, 40],
			],
			1100
		);
	}

	#createBreathWith(fans: number[][], restTime: number): Creator {
		return seq(
			act(WalkPath, { speed: 70, path: () => this.#getPathToEdge() }),
			act(Telegraph, {
				duration: 700,
				squash: 0.15,
				flashColor: fireColor,
			}),
			...fans.map((spread) =>
				act(RangedFireBall, {
					speed: 100,
					count: 1,
					postAttackTime: 450,
					spread,
				})
			),
			act(Tired, { duration: restTime, pushable: false })
		);
	}

	#createVolley(): Creator {
		return seq(
			act(Telegraph, { duration: 600, shake: 1, flashColor: fireColor }),
			act(RangedFireBall, { speed: 180, postAttackTime: 350, count: 5 })
		);
	}

	/**
	 * Crouch, leap onto the player, and blast a ring of fire. Landing wears
	 * the boss out so the player can hit it with a sword before it leaps back
	 * home.
	 */
	#createLeapAttack(): Creator {
		return this.#createLeaps(1, 2200);
	}

	/**
	 * Leap twice, landing on the player each time, before resting.
	 */
	#createDoubleLeapAttack(): Creator {
		return this.#createLeaps(2, 2800);
	}

	#createLeaps(count: number, restTime: number): Creator {
		const leap = (crouchTime: number) =>
			seq(
				act(Telegraph, { duration: crouchTime, squash: 0.3, dust: true }),
				act(Leap, { shakeOnLand: true }),
				act(FireBallRing, { speed: 70, postAttackTime: 500, count: 14 })
			);
		return seq(
			run(() => {
				this.#homePosition.x = this.x;
				this.#homePosition.y = this.y;
				this.data.set(DataKeys.EnemyTouchDamage, 2);
			}),
			leap(600),
			// Later leaps follow quickly; the crouch still warns that it's coming.
			...Array.from({ length: count - 1 }, () => leap(400)),
			act(Tired, { duration: restTime, pushable: false, statusIcon: 0 }),
			act(Leap, { targetPosition: this.#homePosition, shakeOnLand: true }),
			run(() => {
				this.data.set(DataKeys.EnemyTouchDamage, 1);
			})
		);
	}

	/**
	 * The tiles along the way from the boss to the tile next to the lava
	 * closest to the player.
	 */
	#getPathToEdge(): TilePosition[] {
		const room = getActiveRoom();
		if (!room || !this.body) {
			return [];
		}
		const map = getMap();
		const left = map.worldToTileX(room.x ?? 0) ?? 0;
		const top = map.worldToTileY(room.y ?? 0) ?? 0;
		const right = left + Math.floor((room.width ?? 0) / map.tileWidth);
		const bottom = top + Math.floor((room.height ?? 0) / map.tileHeight);
		const isInRoom = (x: number, y: number) =>
			x >= left && x < right && y >= top && y < bottom;
		const getProperties = (x: number, y: number) => {
			const tile = map.getTileAt(x, y, true, "Background");
			return tile && isTileWithPropertiesObject(tile)
				? tile.properties
				: undefined;
		};
		const isFloor = (x: number, y: number) => {
			const properties = getProperties(x, y);
			if (!isInRoom(x, y) || !properties) {
				return false;
			}
			const stuff = map.getTileAt(x, y, false, "Stuff");
			return !properties.collides && !properties.isLava && !stuff?.collides;
		};
		const isLava = (x: number, y: number) =>
			isInRoom(x, y) && Boolean(getProperties(x, y)?.isLava);
		const key = (x: number, y: number) => `${x},${y}`;
		const directions = [
			[1, 0],
			[-1, 0],
			[0, 1],
			[0, -1],
		];

		// Find every tile the boss can walk to, remembering how it got there.
		const start = {
			x: map.worldToTileX(this.body.center.x) ?? 0,
			y: map.worldToTileY(this.body.center.y) ?? 0,
		};
		const cameFrom = new Map<string, TilePosition | undefined>([
			[key(start.x, start.y), undefined],
		]);
		const queue: TilePosition[] = [start];
		const reachable: TilePosition[] = [];
		while (queue.length > 0) {
			const current = queue.shift() as TilePosition;
			reachable.push(current);
			directions.forEach(([dx, dy]) => {
				const next = { x: current.x + dx, y: current.y + dy };
				if (isFloor(next.x, next.y) && !cameFrom.has(key(next.x, next.y))) {
					cameFrom.set(key(next.x, next.y), current);
					queue.push(next);
				}
			});
		}

		// The edge is the boss's side of the lava, where there's floor on the
		// other side of it.
		const edges = reachable.filter((tile) =>
			directions.some(
				([dx, dy]) =>
					isLava(tile.x + dx, tile.y + dy) &&
					isFloor(tile.x + dx * 2, tile.y + dy * 2) &&
					!cameFrom.has(key(tile.x + dx * 2, tile.y + dy * 2))
			)
		);
		const player = getPlayerOrThrow();
		const toWorld = (tile: TilePosition) => ({
			x: map.tileToWorldX(tile.x) ?? 0,
			y: map.tileToWorldY(tile.y) ?? 0,
		});
		const center = (tile: TilePosition) => ({
			x: toWorld(tile).x + map.tileWidth / 2,
			y: toWorld(tile).y + map.tileHeight / 2,
		});
		const goal = edges.reduce<TilePosition | undefined>(
			(closest, tile) =>
				!closest ||
				Phaser.Math.Distance.BetweenPoints(center(tile), player.body.center) <
					Phaser.Math.Distance.BetweenPoints(
						center(closest),
						player.body.center
					)
					? tile
					: closest,
			undefined
		);

		const path: TilePosition[] = [];
		for (
			let tile = goal;
			tile && key(tile.x, tile.y) !== key(start.x, start.y);
			tile = cameFrom.get(key(tile.x, tile.y))
		) {
			path.unshift(center(tile));
		}
		return path;
	}
}
