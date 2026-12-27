"""Grading checks using synthetic rubrics only."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch
from decimal import Decimal

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'code'))
import grader


class MarksTests(unittest.TestCase):
    def test_aligned_marks(self):
        def check(maxima,values,marks):
            result=dict(score=sum(values),clear=True,confidence=1,review=False,
                points=[dict(id=i,max=m,earned=v,evidence='test') for i,(m,v) in enumerate(zip(maxima,values))])
            return grader.eligible(result,3,marks,Decimal('1'))
        marks=[(Decimal('1'),''),(Decimal('2'),'答不全不给分')]
        self.assertTrue(check([1,2],[1,0],marks))
        self.assertFalse(check([1,2],[1,1],marks))
        self.assertFalse(check([2,1],[1,1],marks))
        self.assertFalse(check([3],[2],marks))
        self.assertFalse(check([1,2],[.5,1.5],marks))
        self.assertTrue(check([1,2],[0,1],[(1,''),(2,'答不全给1分')]))
    def test_format(self):
        self.assertEqual(grader.response_text(['甲','[未答]','乙'],'；'),'甲；[未答]；乙')
        for bad in (True,[],['好',None],[''],[{'score':0}]):
            with self.assertRaises(ValueError):grader.response_text(bad,'；')
    def test_rubric_error_before_request(self):
        p=dict(question='1',step='1',image='',automatic=True,rules='1. 示例【2分】')
        p['maxScore']='6'
        with patch.object(grader,'ask') as model:
            self.assertIn('未发送',grader.grade({},p,grader.BatchLedger())['error'])
            model.assert_not_called()

if __name__=='__main__':unittest.main()
