import base64
import io
import struct
import json
import sys
import unittest
import tempfile
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
from pathlib import Path
from threading import Thread
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'code'))
import grader


class BatchTests(unittest.TestCase):
    def setUp(self):
        self.server = grader.ThreadingHTTPServer(('127.0.0.1', 0), grader.Handler)
        self.server.ledger = grader.BatchLedger()
        self.server.config = dict(origin='chrome-extension://test', session='test',
                                  url=grader.endpoint('https://example.invalid'), model='mock')
        self.addCleanup(self.server.server_close)
        port = patch.object(grader, 'PORT', self.server.server_port)
        port.start()
        self.addCleanup(port.stop)
        model = patch.object(grader, 'ask', return_value=dict(score=4, answer='x', reason='y'))
        self.ask = model.start()
        self.addCleanup(model.stop)
        Thread(target=self.server.serve_forever, args=(0.02,), daemon=True).start()
        self.addCleanup(self.server.shutdown)
        raw = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=')
        self.data = dict(session='test', task='a' * 64, question='28.2', maxScore='6', step='1',
                         image='data:image/png;base64,' + base64.b64encode(raw).decode(), rules='rules')

    def post(self, path='/batch-grade', **changes):
        conn = HTTPConnection('127.0.0.1', self.server.server_port, timeout=5)
        try:
            body = {} if path == '/info' else {**self.data, **changes}
            conn.request('POST', path, json.dumps(body),
                         {'Origin': 'chrome-extension://test', 'Content-Type': 'application/json'})
            return json.loads(conn.getresponse().read())
        finally:
            conn.close()

    def test_native_batch(self):
        self.ask.return_value.update(clear=True, review=False, confidence=.99,
            points=[dict(id='A', earned=4, max=6, evidence='test')])
        data = dict(self.data, automatic=True)
        requests = [('info', {}), ('batch-grade', dict(data, session='old')),
                    ('batch-grade', data), ('batch-grade', data)]
        source, sink = io.BytesIO(), io.BytesIO()
        for i, (action, payload) in enumerate(requests):
            encoded = json.dumps(dict(id=i, action=action, data=payload)).encode()
            source.write(struct.pack('<I', len(encoded)) + encoded)
        source.seek(0)
        with tempfile.TemporaryDirectory() as tmp, patch.dict(grader.os.environ, LOCALAPPDATA=tmp), \
                patch.object(grader, 'load_config', return_value=self.server.config), \
                patch.object(sys, 'stdin', buffer=source), patch.object(sys, 'stdout', buffer=sink):
            grader.native_main()
        sink.seek(0)
        replies = []
        for i in range(len(requests)):
            size, = struct.unpack('<I', sink.read(4))
            reply = json.loads(sink.read(size))
            self.assertEqual(reply['id'], i)
            replies.append(reply['result'])
        self.assertTrue(replies[0]['autoGuard'])
        self.assertIn('error', replies[1])
        self.assertTrue(replies[2]['eligible'])
        self.assertIn('error', replies[3])
        self.ask.assert_called_once()

    def test_concurrent_windows(self):
        with ThreadPoolExecutor(max_workers=5) as pool:
            replies = list(pool.map(lambda i: self.post(), range(5)))
        self.assertEqual(sum(reply.get('score') == 4 for reply in replies), 1)
        self.assertEqual(sum('密号' in reply.get('error', '') for reply in replies), 4)
        self.ask.assert_called_once()
        self.assertNotIn(self.data['task'], str(self.ask.call_args))

    def test_auto_eligibility(self):
        points = [dict(id='1', earned=4, max=6, evidence='e')]
        valid = dict(score=4, clear=True, review=False, confidence=0.99, points=points)
        self.assertTrue(grader.eligible(valid, 6))
        for change in [dict(score=None),dict(review=True),dict(clear=False),dict(confidence=.97),
                       dict(points=[]),dict(points=points*2),dict(score=5),
                       dict(points=[dict(points[0], evidence='')]),dict(points=[dict(points[0],max=5)])]:
            self.assertFalse(grader.eligible({**valid, **change}, 6))
        self.ask.return_value = dict(**valid, answer='a', reason='r')
        self.assertTrue(self.post(automatic=True)['eligible'])

    def test_persistent_reservation(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d)/'attempts.sqlite'
            with ThreadPoolExecutor(max_workers=5) as pool:
                answers=list(pool.map(lambda _:grader.PersistentLedger(path).reserve('1'*64, b'image'), range(5)))
            self.assertEqual(answers.count(None), 1)
            self.assertIsNotNone(grader.PersistentLedger(path).reserve('2'*64, b'image'))
            self.assertIsNotNone(grader.PersistentLedger(path).reserve('1'*64, b'other'))

    def test_reused_image(self):
        self.assertEqual(self.post()['score'], 4)
        self.assertIn('相同', self.post(task='b' * 64)['error'])
        self.ask.assert_called_once()

    def test_unknown_outcome(self):
        self.ask.return_value = {'error': 'timeout'}
        self.assertEqual(self.post()['error'], 'timeout')
        self.assertIn('密号', self.post()['error'])
        self.ask.assert_called_once()

    def test_invalid_then_corrected_and_single(self):
        self.assertTrue(self.post('/info')['batchGuard'])
        for invalid in [dict(session='old'), dict(task=''), dict(step='0'), dict(image='bad')]:
            self.assertIn('error', self.post(**invalid))
        self.ask.assert_not_called()
        self.assertEqual(self.post()['score'], 4)
        self.assertIn('error', self.post('/grade', task=None))
        self.ask.assert_called_once()


if __name__ == '__main__':
    unittest.main()
