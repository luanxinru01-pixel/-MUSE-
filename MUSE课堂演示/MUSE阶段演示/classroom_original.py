"""从对应 domain_chatbot.py 原样摘出的状态表及转移函数。"""

states = {
    'Greeting': {
        'next': 'CollectAge',
        'description': "Greet the user and introduce the chatbot's purpose.",
        'collectedDataName': None  # No data collected in this state
    },
    'CollectAge': {
        'next': 'CollectGender',
        'description': "Ask the user for their age.",
        'collectedDataName': 'age'  # Collecting age
    },
    'CollectGender': {
        'next': 'CollectCurrentWeight',
        'description': "Ask the user for their gender.",
        'collectedDataName': 'gender'  # Collecting gender
    },
    'CollectCurrentWeight': {
        'next': 'CollectHeight',
        'description': "Ask the user for their current weight.",
        'collectedDataName': 'currentWeight'  # Collecting current weight
    },
    'CollectHeight': {
        'next': 'CollectActivityLevel',
        'description': "Ask the user for their height.",
        'collectedDataName': 'height'  # Collecting height
    },
    'CollectActivityLevel': {
        'next': 'CollectGoalWeight',
        'description': "Ask the user about their activity level.",
        'collectedDataName': 'activityLevel'  # Collecting activity level
    },
    'CollectGoalWeight': {
        'next': 'ProvideAdvice',
        'description': "Ask the user for their weight loss goal.",
        'collectedDataName': 'goalWeight'  # Collecting goal weight
    },
    'ProvideAdvice': {
        'next': 'Unhandled',
        'description': "Provide personalized weight loss advice based on the user's inputs.",
        'collectedDataName': None  # No data collected in this state
    },
    'Unhandled': {
        'next': None,
        'description': "Handle any unrelated or unclear inputs by guiding the user back to the conversation or asking for clarification.",
        'collectedDataName': None  # Varies based on the user input
    }
}


def next_state(current_state):
    """
    Determines the next state based on the current state.

    Parameters:
    - current_state: The current state of the conversation.

    Returns:
    - The name of the next state.
    """
    # Get the next state from the current state's information
    next_state = states[current_state]['next']

    # If there's no next state defined, it means we're at the end of the flow or in an unhandled situation
    if not next_state:
        return None

    return next_state
