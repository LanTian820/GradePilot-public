"""Transport and crash tests with no network traffic."""
import base64
import io
import json
import os
from pathlib import Path
import ssl
import struct
import sys
import tempfile
import unittest
from unittest.mock import Mock,patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'code'))
import grader

CONFIG=dict(url=grader.endpoint('https://example.invalid/v1'), model='test',key='fake',session='s')
ANSWER=dict(answer='x',reason='ok',score=0)
BODY=json.dumps({'choices':[{'message':{'content':json.dumps(ANSWER)}}]}).encode()

class SafeSend(unittest.TestCase):
    def setUp(self):
        self.sockets=[]
        def make(*args,**kwargs):
            c=Mock()
            c.getresponse.return_value.status=200
            c.getresponse.return_value.read.return_value=BODY
            self.sockets.append(c)
            return c
        self.make=make
        self.sleep=patch.object(grader.time,'sleep').start()
        self.addCleanup(patch.stopall)

    def run_case(self,errors,allow=True,write=None,read=None,status=200,wait=None):
        self.sockets.clear()
        auth=Mock(return_value=allow)
        def connection(*args,**kwargs):
            c=self.make()
            if len(self.sockets)<=len(errors):c.connect.side_effect=errors[len(self.sockets)-1]
            c.request.side_effect=write
            c.getresponse.side_effect=wait
            c.getresponse.return_value.status=status
            c.getresponse.return_value.read.side_effect=read
            return c
        with patch.object(grader,'HTTPSConnection',connection):
            result=grader.ask(dict(CONFIG,authorize=auth),[])
        self.assertTrue(all(c.close.called for c in self.sockets))
        self.posts=sum(c.request.call_count for c in self.sockets)
        self.assertLessEqual(self.posts,1)
        return result

    def test_reconnect(self):
        self.assertEqual(self.run_case([TimeoutError(),ConnectionResetError()]),ANSWER)
        self.assertEqual((len(self.sockets),self.posts,self.sleep.call_count),(3,1,2))
        self.sockets[-1].sock.settimeout.assert_called_with(180)
    def test_limit(self):
        self.assertIn('未发送',self.run_case([TimeoutError()]*4)['error'])
        self.assertEqual((len(self.sockets),self.posts),(3,0))
    def test_bad_cert(self):
        self.assertIn('error',self.run_case([ssl.SSLCertVerificationError()]))
        self.assertEqual((len(self.sockets),self.posts),(1,0))
    def test_cancel_after_retry(self):
        self.assertIn('未发送',self.run_case([TimeoutError()],allow=False)['error'])
        self.assertEqual(self.posts,0)
    def test_post_uncertain(self):
        for kw in [dict(write=ConnectionResetError()),dict(wait=TimeoutError()),dict(wait=ConnectionResetError()),
                   dict(read=TimeoutError()),dict(read=grader.HTTPException()),dict(read=ValueError()),
                   dict(status=429),dict(status=503),dict(status=401)]:
            with self.subTest(kw=kw):
                self.assertIn('未重发',self.run_case([],**kw)['error'])
                self.assertEqual((len(self.sockets),self.posts),(1,1))

    def test_native_ack_and_single_batch_collision(self):
        data=dict(task='b'*64,question='1',maxScore='1',step='1',session='s',rules='r',guardReady=True,
                  image='data:image/png;base64,'+base64.b64encode(b'\x89PNG\r\n\x1a\ntest').decode())
        def call(messages):
            raw=io.BytesIO()
            for msg in messages:
                encoded=json.dumps(msg).encode()
                raw.write(struct.pack('<I',len(encoded))+encoded)
            raw.seek(0)
            out=io.BytesIO()
            with patch.object(sys,'stdin',buffer=raw),patch.object(sys,'stdout',buffer=out):
                grader.native_main()
            out.seek(0)
            replies=[]
            while header:=out.read(4):
                replies.append(json.loads(out.read(struct.unpack('<I',header)[0])))
            return replies
        req=dict(id=1,data=data,action='grade')
        with tempfile.TemporaryDirectory() as tmp,patch.dict(os.environ,LOCALAPPDATA=tmp), \
             patch.object(grader,'HTTPSConnection',self.make),patch.object(grader,'load_config',return_value=CONFIG), \
             patch.object(grader,'token_urlsafe',return_value='nonce'):
            replies=call([req,dict(id=1,ready='nonce',allow=True)])
            self.assertEqual(replies[0]['ready'],'nonce')
            self.assertEqual(replies[1]['result']['score'],0)
            blocked=call([dict(req,action='batch-grade')])
            self.assertIn('未重复',blocked[0]['result']['error'])
            data['task']='c'*64
            data['image']=data['image'][:-4]+'QUJD'
            self.assertIn('未发送',call([req,dict(id=1,ready='bad',allow=True)])[1]['result']['error'])
            self.assertEqual(sum(c.request.call_count for c in self.sockets),1)

if __name__=='__main__':unittest.main()
