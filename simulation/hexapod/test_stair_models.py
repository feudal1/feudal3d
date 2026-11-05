"""Physics regressions for morphology and the staged stair controller."""
import unittest
import json
from pathlib import Path
import mujoco
import numpy as np
from train_stairs import StairEnv, LOWER
from terrain_gait import (inverse_kinematics, TerrainGait, StagedTerrainGait,
                          MEAN, STAGE_DEFAULT)


class StairModelTests(unittest.TestCase):
    def test_stored_baseline_and_stage_reset_reproduce(self):
        policy = json.loads((Path(__file__).parent/'results/250mm-open-180mm-policy-20261104.json').read_text())
        params = np.array(policy['parameters'])
        env = StairEnv(.18, .25, 3, 50, landing=.6, low_reach_cap=.5,
                       pitch_limit=1.05, open_risers=True)
        _, ordinary = env.rollout(params, True)
        self.assertAlmostEqual(ordinary['progress_m'], .705, places=3)
        self.assertEqual(ordinary['max_supported_step'], 2)
        staged = np.concatenate((params, STAGE_DEFAULT))
        _, first = env.rollout(staged, True)
        _, second = env.rollout(staged, True)
        self.assertEqual(first, second)
        self.assertEqual(ordinary, first)
        env.close()

    def test_inverse_kinematics_matches_compiled_morphologies(self):
        for horizontal, upper, lower in ((1., .175, LOWER), (.6, .175, LOWER),
                                          (.7, .19, .32), (.8, .22, .38)):
            with self.subTest(horizontal=horizontal, upper=upper, lower=lower):
                env = StairEnv(.18, .25, 3, 1, horizontal_scale=horizontal,
                               upper_length=upper, lower_length=lower,
                               travel=(1.1, 1.05))
                env.data.qpos[:3] = 0
                env.data.qpos[3:7] = [1, 0, 0, 0]
                for pose in ([.1, -.2, .2], [-.1, .15, -.15], [0, 0, 0]):
                    env.data.qpos[env.qpos] = np.tile(pose, 6)
                    mujoco.mj_forward(env.model, env.data)
                    solved = inverse_kinematics(
                        env.data.geom_xpos[env.foot_ids], env.legs,
                        1.1, 1.05, upper, lower, horizontal)
                    np.testing.assert_allclose(solved, np.tile(pose, 6), atol=3e-4)
                env.close()

    def test_zero_stage_deltas_preserve_approach_commands(self):
        env = StairEnv(.18, .25, 3, 1)
        env.data.qpos[:3] = [-.45, 0, .245]
        env.data.qpos[3:7] = [1, 0, 0, 0]
        mujoco.mj_forward(env.model, env.data)
        ordinary = TerrainGait(env, MEAN.copy(), env.legs)
        staged = StagedTerrainGait(env, np.concatenate((MEAN, STAGE_DEFAULT)), env.legs)
        for time in np.arange(0., 4., .015):
            np.testing.assert_allclose(ordinary.control(time), staged.control(time), atol=1e-12)
        env.close()

    def test_failed_landing_does_not_increment_contact_level(self):
        env = StairEnv(.18, .25, 3, 1, contact_gait=True)
        env.data.qpos[:3] = [-.45, 0, .245]
        env.data.qpos[3:7] = [1, 0, 0, 0]
        mujoco.mj_forward(env.model, env.data)
        gait = TerrainGait(env, MEAN.copy(), env.legs)
        gait.control(1.21)
        # A desired point on a board is not evidence of an actual landing.
        gait.target[:] = [.10, -.25, .282]
        gait.control(1.21 + MEAN[1])
        self.assertEqual(gait.placed_levels[0], 0)
        env.close()

    def test_long_model_initial_feet_do_not_penetrate_ground(self):
        env = StairEnv(.18, .25, 3, .1, upper_length=.26, lower_length=.45)
        env.data.qpos[:3] = [-.45, 0, env.initial_body_z]
        env.data.qpos[3:7] = [1, 0, 0, 0]
        mujoco.mj_forward(env.model, env.data)
        self.assertGreater(np.min(env.data.geom_xpos[env.foot_ids, 2])-.032, -.02)
        env.close()


if __name__ == '__main__':
    unittest.main()
