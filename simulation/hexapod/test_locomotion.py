import copy
import math
import unittest
import mujoco as mj
import numpy as np
from locomotion import Simulation, load_robot, fk, ik, rollout, game_policy
from deployment import servo_targets

class PhysicsTests(unittest.TestCase):
    def test_analytic_kinematics_matches_mujoco(self):
        sim=Simulation();rng=np.random.default_rng(13)
        for _ in range(12):
            q=rng.uniform([-.4,-.3,-.35],[.4,.3,.35],(6,3))
            sim.data.qpos[:3]=[0,0,0];sim.data.qpos[3:7]=[1,0,0,0];sim.data.qpos[sim.qidx]=q.ravel()
            mj.mj_forward(sim.model,sim.data)
            for i in range(6):
                point=fk(sim.robot,i,q[i]);np.testing.assert_allclose(point,sim.data.geom_xpos[sim.foot_ids[i]],atol=1e-8)
                solved,error=ik(sim.robot,i,point)
                self.assertLess(error,1e-8);np.testing.assert_allclose(solved,q[i],atol=1e-7)
    def test_no_actuation_cannot_translate_command_into_motion(self):
        sim=Simulation();sim.model.actuator_ctrlrange[:]=0
        for _ in range(30): sim.step(.1,(0,-.055,0))
        self.assertTrue(sim.fallen)
        # Free body cannot track the virtual controller reference without motor effort.
        self.assertLess(abs(float(sim.data.qpos[1])),.05)
    def test_held_out_randomized_contact_locomotion(self):
        for seed in (731,983):
            _,info=rollout(game_policy() or load_robot()['gait'],6,seed,True)
            self.assertTrue(info['success'],info)
            self.assertLess(info['slipMps'],.03)
    def test_delay_rate_limit_and_invalid_command(self):
        sim=Simulation();previous=sim.filtered.copy();sim.control()
        self.assertTrue(np.all(np.abs(sim.filtered-previous)<=np.tile(sim.robot['actuators']['maxSpeedRadS'],6)/50+1e-8))
        with self.assertRaises(ValueError):sim.step(.1,[float('nan'),0,0])
    def test_uncalibrated_hardware_export_is_refused(self):
        robot=load_robot()
        with self.assertRaisesRegex(ValueError,'Measured'):servo_targets(robot,[0]*18,robot['calibration'])
        robot=copy.deepcopy(robot);robot['calibrated']=True
        calibration={'verified':True,'jointIds':list(range(1,19)),'zeroTicks':[500]*18,'direction':[1,-1,1]*6,'ticksPerRad':[200]*18,'minTicks':[100]*18,'maxTicks':[900]*18}
        targets=servo_targets(robot,[.1]*18,calibration)
        self.assertEqual(targets[0]['positionTicks'],520);self.assertEqual(targets[1]['positionTicks'],480)
        with self.assertRaisesRegex(ValueError,'speed'):servo_targets(robot,[.1]*18,calibration,previous=[0]*18,dt=.02)
    def test_stop_and_turn_remain_physical(self):
        sim=Simulation(gait=game_policy())
        for _ in range(10):sim.step(.1)
        for _ in range(40):sim.step(.1,(.02,-.04,.12))
        self.assertFalse(sim.fallen)
        before=sim.data.qpos[:2].copy()
        for _ in range(25):sim.step(.1)
        self.assertFalse(sim.fallen)
        self.assertLess(float(np.linalg.norm(sim.data.qpos[:2]-before)),.05)

if __name__=='__main__':unittest.main()
