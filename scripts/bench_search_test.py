"""Test the comparison rules without starting any binaries."""
import unittest

from bench_search import benchmark, verify


class ComparisonTests(unittest.TestCase):
    def test_only_order_and_leading_dot_slash_are_cosmetic(self):
        expected = [b'a:1:hit', b'b:2:hit']
        self.assertIsNone(verify(0, b'./b:2:hit\na:1:hit\n', 0, expected))
        for wrong in (b'a:1:hit\na:1:hit\n', b'a:1:hit\nb:3:hit\n',
                      b'a:1:hit\nb:2:hit', b'a:1:hit\nb:2:hit\n\n'):
            self.assertIsNotNone(verify(0, wrong, 0, expected))
        self.assertIsNotNone(verify(0, b'', 1, []))
        self.assertIsNotNone(verify(1, b'', 0, []))

    def test_all_preflights_before_timing_and_bad_rows_excluded(self):
        calls = []

        def fake(argv, output, sample):
            calls.append((argv[0], sample is not None))
            if sample is not None:
                sample.update(wall_ns=2_000_000, cpu_ns=500_000)
            return 0  # Wrong for an rg miss, right for an fd miss.

        cases = [('miss', family, [], []) for family in ('fd', 'rg')]
        fd, rg = benchmark(cases, {'fd': fake, 'rg': fake}, 1, 2)
        self.assertEqual(calls, [('fd', False), ('rg', False), ('fd', False), ('fd', True), ('fd', True)])
        self.assertIn('incomparable', rg['tools']['rg'])
        self.assertNotIn('samples', rg['tools']['rg'])
        self.assertEqual(fd['tools']['fd']['median_ms'], {'wall': 2, 'cpu': 0.5})
        self.assertFalse(fd['paired'])

    def test_one_changed_result_discards_the_series(self):
        replies = iter([b'one\n', b'one\n', b'two\n'])

        def fake(argv, output, sample):
            output.write(next(replies))
            return 0

        case, = benchmark([('one', 'fd', [], [b'one'])], {'bfd': fake}, 0, 3)
        row = case['tools']['bfd']
        self.assertIn('first difference', row['incomparable'])
        self.assertNotIn('samples', row)


if __name__ == '__main__':
    unittest.main()
