"""Convert one real ZeMA sheet-metal teleop episode (thyssenkrupp UC-01) to browser JSON.

Source: private ZeMA dataset `g1-metal-plates-holdout` (LeRobot v2.1, 15 Hz, 43-dim state/action,
same modality.json as NVIDIA AppleToPlate, recorded with g1-dex3-data-recording).
Measured values only; nothing is synthesized. Run: npm run prepare:uc01 [-- --episode 236]
NOTE: publishing requires partner approval (thyssenkrupp / ZeMA).
"""
import json, pathlib, argparse, hashlib, subprocess
import pyarrow.parquet as pq

p = argparse.ArgumentParser()
p.add_argument('--episode', type=int, default=236)
args = p.parse_args()
key = f'{args.episode:06d}'
site = pathlib.Path(__file__).resolve().parents[1]
src = pathlib.Path('/Users/sebastian/develop/emai/use-cases/thyssenkrupp-video-to-data/cluster/data_thyssenkrupp/g1-metal-plates-holdout')
out = site / 'public/data'
layout = json.loads((out / 'joint-layout.json').read_text())
groups = ['left_leg', 'right_leg', 'waist', 'left_arm', 'right_arm', 'left_hand', 'right_hand']
joints = [j for g in groups for j in layout['state'][g]]
action_joints = [j for g in groups for j in layout['action'][g]]
parquet = src / f'data/chunk-000/episode_{key}.parquet'
t = pq.read_table(parquet, columns=['timestamp', 'observation.state', 'action']).to_pydict()
frames = []
for i, ts in enumerate(t['timestamp']):
    s, a = t['observation.state'][i], t['action'][i]
    assert len(s) == len(a) == 43
    frames.append({'t': round(float(ts), 4), 'q': [round(float(x), 5) for x in s], 'a': [round(float(x), 5) for x in a]})
task = json.loads((src / 'meta/tasks.jsonl').read_text().splitlines()[0])['task']
ep = {
    'id': args.episode, 'fps': 15, 'dataset': 'zemarobotik/g1-metal-plates-holdout (private)',
    'task': task, 'license': 'proprietary - ZeMA / EmAI, partner approval required',
    'attribution': 'ZeMA gGmbH / EmAI (HNNA, East Side Fab)',
    'parquetSha256': hashlib.sha256(parquet.read_bytes()).hexdigest(),
    'jointNames': joints, 'actionJointNames': action_joints, 'jointLayoutSource': 'joint-layout.json',
    'frames': frames, 'duration': frames[-1]['t'],
    'note': 'Measured joints and commanded targets from a real VR-teleoperated demonstration at ZeMA. Root fixed; object poses are reconstructions.',
}
(out / f'uc01-episode-{key}.json').write_text(json.dumps(ep, separators=(',', ':')))
print(f'{len(frames)} frames, {frames[-1]["t"]:.2f}s')
video = src / f'videos/chunk-000/observation.images.ego_view/episode_{key}.mp4'
mp4 = out / f'uc01-episode-{key}.mp4'
subprocess.run(['ffmpeg', '-y', '-hide_banner', '-loglevel', 'error', '-i', str(video), '-c:v', 'libx264', '-crf', '27', '-preset', 'slow',
                '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', str(mp4)], check=True)
subprocess.run(['ffmpeg', '-y', '-hide_banner', '-loglevel', 'error', '-ss', '1', '-i', str(mp4), '-frames:v', '1', '-q:v', '4',
                str(out / f'uc01-episode-{key}.jpg')], check=True)
