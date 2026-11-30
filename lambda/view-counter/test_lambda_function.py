import json
import unittest
from unittest import mock

import lambda_function as lf


def event(method):
    return {"requestContext": {"http": {"method": method}}}


class FakeTable:
    def __init__(self, views=None, fail=False):
        self.views = views
        self.fail = fail
        self.update_calls = []

    def update_item(self, **kwargs):
        if self.fail:
            raise RuntimeError("boom")
        self.update_calls.append(kwargs)
        self.views = (self.views or 0) + 1
        return {"Attributes": {"views": self.views}}

    def get_item(self, **kwargs):
        if self.fail:
            raise RuntimeError("boom")
        return {"Item": {"id": "1", "views": self.views}} if self.views is not None else {}


class HandlerTests(unittest.TestCase):
    def run_with(self, table, method):
        with mock.patch.object(lf, "_get_table", return_value=table):
            return lf.lambda_handler(event(method), None)

    def test_post_increments_atomically_and_returns_new_value(self):
        table = FakeTable(views=1001)
        res = self.run_with(table, "POST")
        self.assertEqual(res["statusCode"], 200)
        self.assertEqual(json.loads(res["body"]), {"views": 1002})
        call = table.update_calls[0]
        self.assertEqual(call["Key"], {"id": "1"})
        self.assertEqual(call["UpdateExpression"], "ADD #v :one")
        self.assertEqual(call["ReturnValues"], "UPDATED_NEW")

    def test_post_creates_the_attribute_when_missing(self):
        res = self.run_with(FakeTable(views=None), "POST")
        self.assertEqual(json.loads(res["body"]), {"views": 1})

    def test_get_reads_without_writing(self):
        table = FakeTable(views=1001)
        res = self.run_with(table, "GET")
        self.assertEqual(json.loads(res["body"]), {"views": 1001})
        self.assertEqual(table.update_calls, [])

    def test_get_returns_zero_when_item_missing(self):
        res = self.run_with(FakeTable(views=None), "GET")
        self.assertEqual(json.loads(res["body"]), {"views": 0})

    def test_responses_are_not_cacheable(self):
        res = self.run_with(FakeTable(views=1), "GET")
        self.assertEqual(res["headers"]["Cache-Control"], "no-store")

    def test_other_methods_are_rejected(self):
        res = self.run_with(FakeTable(views=1), "DELETE")
        self.assertEqual(res["statusCode"], 405)

    def test_dynamodb_error_returns_generic_500(self):
        for method in ("GET", "POST"):
            res = self.run_with(FakeTable(fail=True), method)
            self.assertEqual(res["statusCode"], 500)
            self.assertEqual(json.loads(res["body"]), {"error": "internal error"})
            self.assertNotIn("boom", res["body"])


if __name__ == "__main__":
    unittest.main()
