"""Website view counter.

POST increments the count with one atomic DynamoDB UpdateItem (ADD) and returns the new value.
GET returns the current value without changing it.
Reached only through CloudFront at /api/views (Lambda function URL with AWS_IAM auth).
"""
import json
import logging
import os

logger = logging.getLogger()
logger.setLevel(logging.INFO)

TABLE_NAME = os.environ.get("TABLE_NAME", "john-richard-bryant.com_stats")
# The existing table keeps its original key and attribute names, so no data migration is needed.
ITEM_KEY = {"id": "1"}
ATTRIBUTE = "views"

try:
    import boto3
except ImportError:  # unit tests run without AWS libraries
    boto3 = None

# Created at init (not per request) so a cold start doesn't count against the handler timeout.
_table = boto3.resource("dynamodb").Table(TABLE_NAME) if boto3 else None


def _get_table():
    return _table


def _response(status, body):
    return {
        "statusCode": status,
        "headers": {"Content-Type": "application/json", "Cache-Control": "no-store"},
        "body": json.dumps(body),
    }


def lambda_handler(event, context):
    method = (event or {}).get("requestContext", {}).get("http", {}).get("method", "GET").upper()
    try:
        if method == "POST":
            result = _get_table().update_item(
                Key=ITEM_KEY,
                UpdateExpression="ADD #v :one",
                ExpressionAttributeNames={"#v": ATTRIBUTE},
                ExpressionAttributeValues={":one": 1},
                ReturnValues="UPDATED_NEW",
            )
            count = int(result["Attributes"][ATTRIBUTE])
        elif method == "GET":
            item = _get_table().get_item(Key=ITEM_KEY).get("Item", {})
            count = int(item.get(ATTRIBUTE, 0))
        else:
            return _response(405, {"error": "method not allowed"})
    except Exception:  # details go to CloudWatch Logs only
        logger.exception("view counter failed")
        return _response(500, {"error": "internal error"})
    return _response(200, {"views": count})
