"""Local adapter for the pinned, offline snapshot schema. Run with Python -I -S -B."""
from __future__ import annotations
from pathlib import Path
from compression import zstd
import hashlib
import heapq
import json
import os
import sqlite3
import sys
import tempfile
import uuid

# Only the isolated, hash-checked reader directory is permitted, never a selected data directory.
sys.path.append(str(Path.cwd() / 'modules'))
import snapshot_reader as reader


class StdlibZstd:
    ZstdError = zstd.ZstdError

    class ZstdDecompressor:
        def __init__(self, *, max_window_size):
            self.limit = (max_window_size * 1024).bit_length() - 1

        def stream_reader(self, src, *, read_across_frames):
            return zstd.ZstdFile(src, 'rb', options={zstd.DecompressionParameter.window_log_max: self.limit})


reader.zstandard = StdlibZstd


def sample(base):
    (base / 'snapshot-manifest.json').write_text(json.dumps({
        'snapshot_id': str(uuid.uuid4()), 'profile': 'full-snapshot-v1',
        'account_username': 'synthetic-self'
    }), encoding='utf-8')
    for name in reader.REQUIRED_DATABASES + ('message/message_0.db',):
        f = base / name
        f.parent.mkdir(exist_ok=True)
        c = sqlite3.connect(f)
        try:
            with c:
                if name == 'contact/contact.db':
                    c.execute('CREATE TABLE contact (username text, nickname text)')
                    c.executemany('INSERT INTO contact VALUES (?,?)',
                                  [('synthetic-a', '示例设计组'), ('synthetic-b', '示例施工组')])
                elif name == 'message/message_0.db':
                    for user in ('synthetic-a', 'synthetic-b'):
                        table = reader.message_table(user)
                        c.execute(f'CREATE TABLE [{table}] (local_id integer, create_time integer, local_type integer, message_content blob)')
                        words = ['周一一起复尺', '确定门厅样板'] if user == 'synthetic-a' else ['不同会话，仅作对照']
                        for i, word in enumerate(words):
                            body = zstd.compress(word.encode('utf-8')) if i else word
                            c.execute(f'INSERT INTO [{table}] VALUES (?,?,?,?)', (i + 1, 1798000000 + i, 1, body))
                else:
                    c.execute('CREATE TABLE studio_fixture (n integer)')
        finally:
            c.close()


def screen(base):
    report = reader.validate_snapshot(base)
    if not report['valid']:
        raise ValueError('snapshot')
    manifest = reader._read_manifest(base)
    return {'files': len(report['checked']), 'snapshot': manifest['snapshot_id'],
            'partial': bool(report['integrity_gaps'])}


def contacts(base, term):
    term = term.casefold().strip()
    hits = []
    for contact in reader.contact_records(base).values():
        if term and term in contact['display_name'].casefold():
            hits.append({'id': contact['chat_id'], 'label': contact['display_name'][:72]})
            if len(hits) >= 30:
                break
    return hits


def messages(base, target, keyword):
    user, _ = reader.select_chat(base, target)
    key = keyword.strip().casefold()
    rows = (r for r in reader.iter_messages(base, user, resolve_media=False)
            if not key or key in r['content'].casefold())
    return [{'text': row['content'][:500], 'at': row['time']}
            for row in heapq.nlargest(30, rows, key=lambda r: r['_sort_key'])]


def message_stats(base, data, status):
    """Count metadata across all selected shards. Never deserialize bodies."""
    from datetime import date, datetime, time, timedelta
    from zoneinfo import ZoneInfo
    zone = ZoneInfo(data['timeZone'])
    begin = date.fromisoformat(data['from'])
    last = date.fromisoformat(data['to'])
    group = data['group']
    if begin > last or group not in ('total', 'day', 'hour'):
        raise ValueError('range')
    start = int(datetime.combine(begin, time.min, zone).timestamp())
    end = int(datetime.combine(last + timedelta(days=1), time.min, zone).timestamp())
    buckets = {}
    chats = set()
    seen = set()
    total = latest = tables = 0
    earliest = None
    partial = status['partial']
    for path in reader.message_databases(base):
        with reader.connect_read_only(path) as conn:
            names = conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
            for (table,) in names:
                if not reader.MESSAGE_TABLE_RE.fullmatch(table):
                    continue
                mapping = reader.table_mapping(conn, table)
                if not reader._compatible_message_mapping(mapping):
                    partial = True
                    continue
                # Table names are validated above. Both columns come from the
                # upstream fixed alias map, never from model or user input.
                stamp = mapping['create_time']
                if stamp not in ('create_time', 'timestamp'):
                    raise ValueError('timestamp')
                tables += 1
                min_ts, max_ts = conn.execute(f'SELECT MIN([{stamp}]), MAX([{stamp}]) FROM [{table}]').fetchone()
                if max_ts is None:
                    continue
                if not isinstance(min_ts, int) or not isinstance(max_ts, int) or max_ts >= 100000000000:
                    raise ValueError('unsupported timestamp')
                earliest = min_ts if earliest is None else min(earliest, min_ts)
                latest = max(latest, max_ts)
                if max_ts < start:
                    continue
                sid = '[server_id]' if mapping.get('server_id') == 'server_id' else 'NULL'
                sql = f'SELECT [{stamp}],{sid} FROM [{table}] WHERE [{stamp}]>=? AND [{stamp}]<?'
                for ts, server_id in conn.execute(sql, (start, end)):
                    if server_id and str(server_id) != '0':
                        identity = (table, str(server_id))
                        if identity in seen:
                            continue
                        seen.add(identity)
                    total += 1
                    chats.add(table)
                    if group != 'total':
                        fmt = '%Y-%m-%d' if group == 'day' else '%Y-%m-%d %H:00'
                        key = datetime.fromtimestamp(ts, zone).strftime(fmt)
                        buckets[key] = buckets.get(key, 0) + 1
    if not tables:
        raise ValueError('unavailable')
    return {'total': total, 'chats': len(chats), 'partial': partial,
            'earliest': datetime.fromtimestamp(earliest, zone).date().isoformat() if earliest else '',
            'latest': datetime.fromtimestamp(latest, zone).date().isoformat() if latest else '',
            'buckets': sorted(buckets.items())}


def proof(extended):
    with tempfile.TemporaryDirectory(dir=Path.cwd()) as scratch:
        base = Path(scratch)
        sample(base)
        status = screen(base)
        records = contacts(base, '设计组')
        if status['files'] != 7 or len(records) != 1 or records[0]['label'] != '示例设计组':
            raise ValueError('contact')
        chat = records[0]['id']
        if [v['text'] for v in messages(base, chat, '')] != ['确定门厅样板', '周一一起复尺']:
            raise ValueError('history')
        if messages(base, chat, '对照') or len(messages(base, chat, '门厅')) != 1:
            raise ValueError('scope')
        if extended:
            stats = message_stats(base, {'from': '2026-01-01', 'to': '2026-12-31', 'group': 'day',
                                          'timeZone': 'Asia/Singapore'}, status)
            if stats['total'] != 3 or stats['chats'] != 2 or sum(n for _, n in stats['buckets']) != 3:
                raise ValueError('aggregate')
            contact_db = base / 'contact/contact.db'
            prev = hashlib.sha256(contact_db.read_bytes()).digest()
            with reader.connect_read_only(contact_db) as c:
                if c.execute('PRAGMA query_only').fetchone()[0] != 1:
                    raise ValueError('write')
            if prev != hashlib.sha256(contact_db.read_bytes()).digest():
                raise ValueError('changed')
            (base / 'contact/contact.db-wal').write_bytes(b'')
            if reader.validate_snapshot(base)['valid']:
                raise ValueError('active-db')
        return {'ok': True, 'suite': 'extended' if extended else 'base',
                'contacts': 1, 'history': 2, 'keyword': 1, 'cross': 0}


def main(data):
    op = data['op']
    if op in ('base', 'extended'):
        return proof(op == 'extended')
    base = Path(data['root'])
    if not base.is_absolute() or base.resolve() != base or not (base / 'snapshot-manifest.json').is_file():
        raise ValueError('snapshot')
    status = screen(base)
    if op == 'select':
        return status
    if status['snapshot'] != data['snapshot']:
        raise ValueError('changed')
    if op == 'stats':
        return message_stats(base, data, status)
    if op == 'contacts':
        return {'items': contacts(base, data['q'])}
    if op == 'messages':
        return {'items': messages(base, data['id'], data['q'])}
    raise ValueError('invalid')


if __name__ == '__main__':
    try:
        out = main(json.load(sys.stdin))
        print(json.dumps(out, ensure_ascii=False))
    except Exception:
        print('{"failed":true}')
        sys.exit(2)
