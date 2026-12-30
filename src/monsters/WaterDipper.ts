import { TeleportToWater, PowerUp, RangedIceBall } from "../lib/behaviors";
import {
	type Creator,
	act,
	check,
	loop,
	sel,
	seq,
	tree,
	until,
} from "../lib/behaviorTree";
import { DataKeys } from "../lib/shared";
import { EnemyManager } from "../lib/EnemyManager";
import { isTileWithPropertiesObject } from "../lib/shared";
import { BaseMonster } from "./BaseMonster";
import { healthBelow } from "../lib/bossBehaviors";

export class WaterDipper extends BaseMonster {
	hitPoints: number = 60;
	primaryColor: number = 0x39b7e0;

	constructor(
		scene: Phaser.Scene,
		enemyManager: EnemyManager,
		x: number,
		y: number
	) {
		super(scene, enemyManager, x, y, "monsters3", 6);
		this.data.set(DataKeys.Pushable, false);
	}

	doesCollideWithTile(
		tile: Phaser.Tilemaps.Tile | Phaser.Types.Physics.Arcade.GameObjectWithBody
	): boolean {
		if (!isTileWithPropertiesObject(tile)) {
			return true;
		}
		if (tile.properties.isWater) {
			return false;
		}
		return true;
	}

	initHitbox(): void {
		// The sprite fills most of its frame and it never walks, so use a much
		// larger hitbox than the default so sword hits match what is drawn.
		this.setSize(this.width * 0.7, this.height * 0.7);
		if (!this.body) {
			return;
		}
		this.setOffset(this.body.offset.x, this.body.offset.y + 3);
	}

	initSprites() {}

	getInitialState() {
		return "main";
	}

	constructNewBehaviorFor(state: string) {
		return tree(
			state,
			loop(
				sel(
					seq(check(healthBelow(this, 0.25)), this.#createPhaseThreeCycle()),
					seq(
						check(healthBelow(this, 0.5)),
						until(healthBelow(this, 0.25), this.#createPhaseTwoCycle())
					),
					until(healthBelow(this, 0.5), this.#createPhaseOneCycle())
				)
			)
		);
	}

	#createPhaseOneCycle(): Creator {
		return seq(
			act(TeleportToWater),
			act(PowerUp),
			act(RangedIceBall, 50, 1000)
		);
	}

	#createPhaseTwoCycle(): Creator {
		return seq(
			act(TeleportToWater),
			act(PowerUp),
			act(RangedIceBall, 70, 500),
			act(RangedIceBall, 70, 1000)
		);
	}

	#createPhaseThreeCycle(): Creator {
		return seq(
			act(TeleportToWater),
			act(PowerUp),
			act(RangedIceBall, 80, 500),
			act(RangedIceBall, 80, 500),
			act(RangedIceBall, 80, 1000)
		);
	}
}
