"""Physics/IK/regression checks; run directly with the hexapod environment."""
import json
import unittest
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import mujoco
import numpy as np

from terrain_gait import MEAN, TerrainGait, inverse_kinematics
from train_stairs import LEGS, StairEnv, _init_search_worker, _search_rollout


class HexapodChecks(unittest.TestCase):
    def test_open_stairs_geometry(self):
        env = StairEnv(.18, .25, 3, .1, open_risers=True)
        for i in range(3):
            g = env.model.geom('step'+str(i))
            self.assertAlmostEqual(g.pos[0] - g.size[0], i*.18)
            self.assertAlmostEqual(g.pos[2] + g.size[2], (i+1)*.25)
            self.assertAlmostEqual(g.size[2]*2, .02)
        # The board has an underside above ground; no full-height riser.
        self.assertAlmostEqual(env.model.geom('step0').pos[2] - .01, .23)
        self.assertAlmostEqual(env.model.geom('step1').pos[0] + .09, .36)
        env.close()

    def test_ik_matches_actual_model(self):
        env = StairEnv(.3, .3, 3, .1)
        rng = np.random.default_rng(81)
        for _ in range(100):
            joints = rng.uniform(-.7, .7, 18)
            env.data.qpos[env.qpos] = joints
            mujoco.mj_forward(env.model, env.data)
            feet = env.data.geom_xpos[env.foot_ids]-env.data.qpos[:3]
            np.testing.assert_allclose(inverse_kinematics(feet, LEGS), joints, atol=4e-6)

    def test_controller_cannot_move_base_or_apply_forces(self):
        env = StairEnv(.3, .3, 3, .1, landing=.9)
        mujoco.mj_forward(env.model, env.data)
        gait = TerrainGait(env, MEAN, LEGS)
        before = {name: getattr(env.data, name).copy() for name in
                  ('qpos', 'qvel', 'qfrc_applied', 'xfrc_applied', 'ctrl')}
        mass = env.model.body_mass.copy()
        limits = env.model.actuator_forcerange.copy()
        for t in np.linspace(0, 12, 801):
            control = gait.control(float(t))
            self.assertTrue(np.isfinite(control).all())
            self.assertTrue(np.all(abs(control) <= .9+1e-10))
        for name, value in before.items():
            np.testing.assert_array_equal(getattr(env.data, name), value)
        np.testing.assert_array_equal(env.model.body_mass, mass)
        np.testing.assert_array_equal(env.model.actuator_forcerange, limits)

    def test_actual_loaded_top_contacts(self):
        env = StairEnv(.3, .3, 1, .1, landing=1.2)
        # Test fixture only: start above a large step top, then let gravity settle.
        env.data.qpos[:3] = [.6, 0., .545]
        mujoco.mj_forward(env.model, env.data)
        for _ in range(500):
            mujoco.mj_step(env.model, env.data)
        self.assertEqual(len(env.top_supports()), 6)
        self.assertTrue(all(v == 1 for v in env.top_supports().values()))
        env = StairEnv(.3, .3, 3, .1)
        mujoco.mj_forward(env.model, env.data)
        self.assertEqual(env.top_supports(), {})

    def test_legacy_policy_regression(self):
        path = Path(__file__).parent/'results/300mm-search-smoke.json'
        saved = json.loads(path.read_text(encoding='utf-8'))
        env = StairEnv(.3, .3, 3, 5.)
        score, info = env.rollout(np.asarray(saved['parameters']))
        self.assertAlmostEqual(score, saved['score'], places=4)
        self.assertEqual(info['progress_m'], saved['repeat_trials'][0]['progress_m'])
        self.assertFalse(info['success'])

    def test_parallel_same_as_serial(self):
        saved = json.loads((Path(__file__).parent/'trained_gait.json').read_text())
        params = [(np.asarray(saved['parameters']), False), (MEAN, True)]
        env = StairEnv(.3, .3, 3, .3, landing=.9)
        expected = [env.rollout(p, terrain=terrain) for p, terrain in params]
        with ProcessPoolExecutor(max_workers=2, initializer=_init_search_worker,
                                 initargs=(.3, .3, 3, .3, .9)) as pool:
            actual = list(pool.map(_search_rollout, params))
        for (score, info), (parallel_score, _, parallel_info) in zip(expected, actual):
            self.assertEqual(score, parallel_score)
            self.assertEqual(info, parallel_info)


if __name__ == '__main__':
    unittest.main(verbosity=2)
