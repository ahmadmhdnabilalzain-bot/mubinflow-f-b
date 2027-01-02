import {
  type BinaryOperationNode,
  type KyselyPlugin,
  OperationNodeTransformer,
  OperatorNode,
  type PluginTransformQueryArgs,
  type PluginTransformResultArgs,
  PrimitiveValueListNode,
  type QueryId,
  type QueryResult,
  type RootOperationNode,
  replaceWithNoncontingentExpression,
  type UnknownRow,
  ValueListNode,
} from 'kysely'

class EmptyLists extends OperationNodeTransformer {
  protected override transformBinaryOperation(
    node: BinaryOperationNode,
    queryId?: QueryId,
  ): BinaryOperationNode {
    const { operator, rightOperand: list } = node
    const empty = (ValueListNode.is(list) || PrimitiveValueListNode.is(list)) && list.values.length === 0
    const membership =
      OperatorNode.is(operator) && (operator.operator === 'in' || operator.operator === 'not in')
    if (empty && membership) {
      return replaceWithNoncontingentExpression(
        node as Parameters<typeof replaceWithNoncontingentExpression>[0],
      )
    }
    return super.transformBinaryOperation(node, queryId)
  }
}

/**
 * Nothing is in an empty list and everything is outside it. PostgreSQL has no way to write one and refuses the query.
 * The plugin Kysely brings along does not look inside subqueries.
 */
export class EmptyListsPlugin implements KyselyPlugin {
  readonly #transformer = new EmptyLists()

  transformQuery({ node, queryId }: PluginTransformQueryArgs): RootOperationNode {
    return this.#transformer.transformNode(node, queryId)
  }

  async transformResult({ result }: PluginTransformResultArgs): Promise<QueryResult<UnknownRow>> {
    return result
  }
}
