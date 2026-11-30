import {
    Button,
    Card,
    Checkbox,
    Divider,
    Grid,
    Select,
    Space,
    Stack,
    Text,
    TextInput,
    Title,
} from '@mantine/core';
import axios from 'axios';
import { useEffect, useState } from 'react';

interface ChoreSet {
    required: string[];
    optional: string[];
}

interface Todo {
    id: number;
    text: string;
    done: boolean;
}

interface MonthlyData {
    bottles: { person: string; done: boolean };
    disneyPlus: Record<string, boolean>;
}

interface TasksData {
    persons: string[];
    kids: string[];
    chores: Record<string, ChoreSet>;
    todos: Record<string, Todo[]>;
    monthly: MonthlyData;
}

const emptyChores = (): ChoreSet => ({ required: ['', ''], optional: ['', ''] });

export function TasksPanel() {
    // Same-origin: the frontend is served by the uschi webserver itself
    const client = axios.create();
    const [data, setData] = useState<TasksData | null>(null);
    const [choreForm, setChoreForm] = useState<Record<string, ChoreSet>>({});
    const [todoPerson, setTodoPerson] = useState<string | null>(null);
    const [newTodo, setNewTodo] = useState('');
    const [loading, setLoading] = useState(true);

    const load = async () => {
        try {
            const response = await client.get<TasksData>('/api/tasks');
            setData(response.data);
            setChoreForm((previous) => {
                const next: Record<string, ChoreSet> = {};
                for (const kid of response.data.kids) {
                    next[kid] =
                        previous[kid] ?? response.data.chores[kid] ?? emptyChores();
                }
                return next;
            });
            setTodoPerson((person) => person ?? response.data.persons[0] ?? null);
        } catch (error) {
            console.error(error);
            setData(null);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        void load();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const saveChores = async () => {
        await client.put('/api/tasks/chores', choreForm);
        await load();
    };

    const newWeek = async () => {
        await client.post('/api/tasks/chores/newweek');
        setChoreForm(
            Object.fromEntries((data?.kids ?? []).map((kid) => [kid, emptyChores()]))
        );
        await load();
    };

    const saveMonthly = async (monthly: MonthlyData) => {
        await client.put('/api/tasks/monthly', monthly);
        await load();
    };

    const newMonth = async () => {
        await client.post('/api/tasks/monthly/newmonth');
        await load();
    };

    const addTodo = async () => {
        if (!todoPerson || !newTodo.trim()) return;
        await client.post(`/api/todos/${encodeURIComponent(todoPerson)}`, {
            text: newTodo,
        });
        setNewTodo('');
        await load();
    };

    const toggleTodo = async (id: number) => {
        if (!todoPerson) return;
        await client.patch(`/api/todos/${encodeURIComponent(todoPerson)}/${id}`);
        await load();
    };

    const cleanupTodos = async () => {
        if (!todoPerson) return;
        await client.post(`/api/todos/${encodeURIComponent(todoPerson)}/cleanup`);
        await load();
    };

    if (loading) {
        return <Text size="sm">Lade Aufgaben...</Text>;
    }
    if (!data) {
        return <Text size="sm">Aufgaben nicht erreichbar.</Text>;
    }

    return (
        <>
            <Card withBorder shadow="sm" padding="md">
                <Title order={4}>Wochenaufgaben</Title>
                <Text size="sm" c="dimmed">
                    2 Pflicht- und 2 freiwillige Aufgaben pro Kind
                </Text>
                <Space h="sm" />
                <Grid>
                    {(data.kids ?? []).map((kid) => (
                        <Grid.Col key={kid} span={6}>
                            <Text fw={700} size="sm">{kid}</Text>
                            <Stack gap="xs" mt={4}>
                                {(['required', 'optional'] as const).map((kind) =>
                                    [0, 1].map((index) => (
                                        <TextInput
                                            key={`${kid}-${kind}-${index}`}
                                            size="xs"
                                            placeholder={
                                                kind === 'required'
                                                    ? `Pflicht ${index + 1}`
                                                    : `Freiwillig ${index + 1}`
                                            }
                                            value={choreForm[kid]?.[kind][index] ?? ''}
                                            onChange={(event) => {
                                                const value = event.currentTarget.value;
                                                setChoreForm((form) => ({
                                                    ...form,
                                                    [kid]: {
                                                        ...form[kid],
                                                        [kind]: form[kid][kind].map((entry, i) =>
                                                            i === index ? value : entry
                                                        ),
                                                    },
                                                }));
                                            }}
                                        />
                                    ))
                                )}
                            </Stack>
                        </Grid.Col>
                    ))}
                </Grid>
                <Space h="sm" />
                <Button size="xs" onClick={saveChores}>
                    Speichern
                </Button>
                <Space h="sm" />
                <Button size="xs" variant="light" color="red" onClick={newWeek}>
                    Neue Woche (Aufgaben leeren)
                </Button>
            </Card>

            <Space h="md" />

            <Card withBorder shadow="sm" padding="md">
                <Title order={4}>Monatliches</Title>
                <Grid>
                    <Grid.Col span={6}>
                        <Text fw={700} size="sm">Flaschen wegbringen</Text>
                        <Select
                            size="xs"
                            mt={4}
                            value={data.monthly?.bottles?.person ?? ''}
                            onChange={(person) =>
                                void saveMonthly({
                                    ...data.monthly,
                                    bottles: {
                                        person: person ?? '',
                                        done: data.monthly?.bottles?.done ?? false,
                                    },
                                })
                            }
                            data={[
                                { value: '', label: '— noch offen —' },
                                ...(data.persons ?? []).map((person) => ({
                                    value: person,
                                    label: person,
                                })),
                            ]}
                        />
                        <Checkbox
                            mt={4}
                            size="xs"
                            label="erledigt"
                            checked={data.monthly?.bottles?.done ?? false}
                            onChange={(event) =>
                                void saveMonthly({
                                    ...data.monthly,
                                    bottles: {
                                        person: data.monthly?.bottles?.person ?? '',
                                        done: event.currentTarget.checked,
                                    },
                                })
                            }
                        />
                    </Grid.Col>
                    <Grid.Col span={6}>
                        <Text fw={700} size="sm">Disney+ bezahlt</Text>
                        <Stack gap="xs" mt={4}>
                            {(data.kids ?? []).map((kid) => (
                                <Checkbox
                                    key={kid}
                                    size="xs"
                                    label={kid}
                                    checked={data.monthly?.disneyPlus?.[kid] ?? false}
                                    onChange={(event) =>
                                        void saveMonthly({
                                            ...data.monthly,
                                            disneyPlus: {
                                                ...data.monthly?.disneyPlus,
                                                [kid]: event.currentTarget.checked,
                                            },
                                        })
                                    }
                                />
                            ))}
                        </Stack>
                    </Grid.Col>
                </Grid>
                <Space h="sm" />
                <Button size="xs" variant="light" color="red" onClick={() => void newMonth()}>
                    Neuer Monat (Haken zuruecksetzen)
                </Button>
            </Card>

            <Space h="md" />

            <Card withBorder shadow="sm" padding="md">
                <Title order={4}>Todos</Title>
                <Text size="sm" c="dimmed">
                    Deine eigene Liste - hinzufugen, abhaken, aufraeumen
                </Text>
                <Space h="sm" />
                <Select
                    size="xs"
                    value={todoPerson}
                    onChange={(person) => setTodoPerson(person)}
                    data={(data.persons ?? []).map((person) => ({
                        value: person,
                        label: person,
                    }))}
                />
                <Space h="sm" />
                <Stack gap="xs">
                    {(data.todos[todoPerson ?? ''] ?? []).map((todo) => (
                        <Checkbox
                            key={todo.id}
                            size="xs"
                            checked={todo.done}
                            onChange={() => void toggleTodo(todo.id)}
                            label={
                                <Text
                                    size="sm"
                                    style={
                                        todo.done
                                            ? { textDecoration: 'line-through', opacity: 0.6 }
                                            : undefined
                                    }
                                >
                                    {todo.text}
                                </Text>
                            }
                        />
                    ))}
                </Stack>
                <Divider my="sm" />
                <TextInput
                    size="xs"
                    placeholder="Neues Todo..."
                    value={newTodo}
                    onChange={(event) => setNewTodo(event.currentTarget.value)}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter') void addTodo();
                    }}
                />
                <Space h="sm" />
                <Button size="xs" onClick={() => void addTodo()}>
                    Hinzufugen
                </Button>
                <Space h="sm" />
                <Button size="xs" variant="light" color="gray" onClick={() => void cleanupTodos()}>
                    Erledigte aufraeumen
                </Button>
            </Card>
        </>
    );
}
