using System.Reflection;
using Xunit.Sdk;
using Xunit.v3;

namespace TB.DanceDance.Tests;

[AttributeUsage(AttributeTargets.Method, AllowMultiple = false)]
public class TestPriorityAttribute : Attribute
{
    public TestPriorityAttribute(int priority)
    {
        Priority = priority;
    }

    public int Priority { get; private set; }
}

/// <summary>
/// Runs the test methods of a class in ascending <see cref="TestPriorityAttribute"/> order
/// (methods without the attribute get priority 0), then by method name.
/// Apply with <c>[TestMethodOrderer(typeof(PriorityOrderer))]</c>. Since xunit v4 a test case orderer
/// only sees the cases of a single method, so ordering across methods needs a method orderer.
/// </summary>
public class PriorityOrderer : ITestMethodOrderer
{
    public IReadOnlyCollection<TTestMethod?> OrderTestMethods<TTestMethod>(IReadOnlyCollection<TTestMethod?> testMethods)
        where TTestMethod : notnull, ITestMethod =>
        testMethods
            .OrderBy(m => GetPriority(m))
            .ThenBy(m => m?.MethodName, StringComparer.OrdinalIgnoreCase)
            .ToList();

    private static int GetPriority(ITestMethod? testMethod) =>
        testMethod is IXunitTestMethod xunitTestMethod
            ? xunitTestMethod.Method.GetCustomAttribute<TestPriorityAttribute>()?.Priority ?? 0
            : 0;
}
