#!/usr/bin/env python3
"""
STC MCU burn tool using stcgal
usage: python tools/burn.py detect --port COM3
       python tools/burn.py flash --port COM3 --hex path/to/file.hex [--chip stc89c52rc]
       python tools/burn.py info --port COM3
"""
import argparse, json, sys, subprocess, os

STCGAL_CMD = os.environ.get('STCGAL_CMD', 'stcgal')


def run_stcgal(args, timeout=30):
    cmd = [STCGAL_CMD] + args
    try:
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return {
            'ok': result.returncode == 0,
            'exitCode': result.returncode,
            'stdout': result.stdout,
            'stderr': result.stderr,
        }
    except subprocess.TimeoutExpired:
        return {'ok': False, 'error': 'stcgal 超时'}
    except FileNotFoundError:
        return {'ok': False, 'error': 'stcgal 未安装，运行: pip install stcgal pyserial'}
    except Exception as e:
        return {'ok': False, 'error': str(e)}


def parse_chip_info(output):
    info = {'chip': 'unknown', 'protocol': 'auto', 'mcu': '', 'flash_kb': 0}
    for line in output.split('\n'):
        if 'Target model:' in line or 'Target MCU:' in line:
            parts = line.split(':')
            if len(parts) > 1:
                info['chip'] = parts[1].strip()
                info['mcu'] = info['chip']
        if 'Protocol:' in line:
            parts = line.split(':')
            if len(parts) > 1:
                info['protocol'] = parts[1].strip()
        if 'Flash size:' in line or 'Code flash:' in line:
            parts = line.split(':')
            if len(parts) > 1:
                try:
                    val = parts[1].strip().replace('KB', '').replace('kB', '').strip()
                    info['flash_kb'] = int(float(val))
                except ValueError:
                    pass
    return info


def detect(port):
    result = run_stcgal(['-P', port], timeout=15)
    if result.get('ok'):
        info = parse_chip_info(result.get('stdout', ''))
        info.update({'port': port, 'raw': result.get('stdout', '')})
        return info
    return result


def flash(port, hex_file, chip=None):
    args = ['-P', port]
    if chip and chip != 'auto':
        args.extend(['-p', chip])
    args.append(hex_file)
    result = run_stcgal(args, timeout=60)
    result['port'] = port
    result['hex'] = hex_file
    return result


def info(port):
    return detect(port)


def list_chips():
    return {
        'ok': True,
        'chips': [
            'stc89c5xrc', 'stc89c5xrd+', 'stc90c5xrc', 'stc10f',
            'stc11f', 'stc12c', 'stc12c5a', 'stc15f', 'stc8a',
            'stc8f', 'stc8g', 'stc8h', 'auto',
        ],
        'names': {
            'stc89c5xrc': 'STC89C51RC/52RC/53RC/58RD+/516RD+',
            'stc89c5xrd+': 'STC89C51RD+/52RD+/LE51RD+/LE52RD+',
            'stc12c5a': 'STC12C5A (12C5A60S2 etc.)',
            'stc15f': 'STC15F (15F2K60S2 etc.)',
            'stc8a': 'STC8A (8A8K64D4 etc.)',
            'stc8h': 'STC8H (8H8K64U etc.)',
            'auto': '自动检测',
        },
    }


def main():
    parser = argparse.ArgumentParser(description='STC MCU burn tool')
    subparsers = parser.add_subparsers(dest='command')

    d = subparsers.add_parser('detect')
    d.add_argument('--port', required=True)

    f = subparsers.add_parser('flash')
    f.add_argument('--port', required=True)
    f.add_argument('--hex', required=True)
    f.add_argument('--chip', default=None)

    i = subparsers.add_parser('info')
    i.add_argument('--port', required=True)

    l = subparsers.add_parser('list-chips')

    args = parser.parse_args()

    if args.command == 'detect':
        result = detect(args.port)
    elif args.command == 'flash':
        result = flash(args.port, args.hex, args.chip)
    elif args.command == 'info':
        result = info(args.port)
    elif args.command == 'list-chips':
        result = list_chips()
    else:
        result = {'ok': False, 'error': '未知命令'}

    json.dump(result, sys.stdout, ensure_ascii=False)
    sys.stdout.write('\n')
    sys.stdout.flush()


if __name__ == '__main__':
    main()
