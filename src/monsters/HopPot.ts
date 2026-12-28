import { WaitForActive, Leap } from "../lib/behaviors";
import { act, fresh, loop, tree, withAim } from "../lib/behaviorTree";
import { EnemyManager } from "../lib/EnemyManager";
import { BaseMonster } from "./BaseMonster";

export class HopPot extends BaseMonster {
	hitPoints: number = 6;

	constructor(
		scene: Phaser.Scene,
		enemyManager: EnemyManager,
		x: number,
		y: number
	) {
		super(scene, enemyManager, x, y, "dungeon_tiles_sprites", 784);
	}

	initSprites() {}

	getInitialState() {
		return "main";
	}

	constructNewBehaviorFor(state: string) {
		return tree(
			state,
			loop(
				act(WaitForActive, { distance: 50 }),
				// Each hop is a different length after a different pause.
				fresh(() =>
					withAim(
						{
							isHidden: true,
							postAttackTime: Phaser.Math.Between(300, 700),
							maxLength: Phaser.Math.Between(15, 40),
						},
						(target) => act(Leap, { jumpTime: 800, targetPosition: target })
					)
				)
			)
		);
	}
}
